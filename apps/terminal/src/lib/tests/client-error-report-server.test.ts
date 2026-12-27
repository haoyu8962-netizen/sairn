import { describe, expect, it, vi } from "vitest";
import { APP_RELEASE_ID } from "@/config/app";
import { CLIENT_ERROR_REPORT_MAX_BYTES, type ClientErrorReport } from "@/lib/error-reporting/report";
import { createErrorReportRateLimiter, handleClientErrorReport } from "@/lib/error-reporting/server";
import { createFixedWindowIpLimiter } from "@/lib/server/fixed-window-ip-limiter";

const VALID_REPORT: ClientErrorReport = {
	schema: 1,
	kind: "react_boundary",
	category: "runtime",
	errorName: "TypeError",
	route: "trade",
	frames: ["asset:10:2"],
	componentFrames: ["source:20:4"],
};

function createReportRequest(body: BodyInit, origin = "https://sairn.ai", headers: HeadersInit = {}): Request {
	return new Request("https://sairn.ai/api/client-error-report", {
		method: "POST",
		headers: {
			origin,
			"content-type": "application/json",
			"sec-fetch-site": "same-origin",
			...headers,
		},
		body,
	});
}

describe("client error report endpoint", () => {
	it("accepts a bounded same-origin report and logs only the validated record", async () => {
		const write = vi.fn();
		const response = await handleClientErrorReport(createReportRequest(JSON.stringify(VALID_REPORT)), {
			now: () => Date.UTC(2026, 6, 31),
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
			write,
		});

		expect(response.status).toBe(202);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("referrer-policy")).toBe("no-referrer");
		expect(write).toHaveBeenCalledWith({
			event: "client_runtime_error",
			receivedAt: "2026-07-31T00:00:00.000Z",
			release: expect.any(String),
			build: expect.any(String),
			...VALID_REPORT,
		});
	});

	it("logs the page's own release beside the server's", async () => {
		const write = vi.fn();
		const report = { ...VALID_REPORT, clientRelease: "cloudfront-2026-12-24-p48", frames: ["asset:DRp9MhCU:1:423764"] };
		const response = await handleClientErrorReport(createReportRequest(JSON.stringify(report)), {
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
			write,
		});

		expect(response.status).toBe(202);
		expect(write).toHaveBeenCalledWith(expect.objectContaining({ ...report, release: APP_RELEASE_ID }));
	});

	it("rejects cross-origin and cross-site requests", async () => {
		const write = vi.fn();
		const crossOrigin = await handleClientErrorReport(
			createReportRequest(JSON.stringify(VALID_REPORT), "https://evil.example"),
			{ write },
		);
		const crossSite = await handleClientErrorReport(
			createReportRequest(JSON.stringify(VALID_REPORT), "https://sairn.ai", {
				"sec-fetch-site": "cross-site",
			}),
			{ write },
		);

		expect(crossOrigin.status).toBe(403);
		expect(crossSite.status).toBe(403);
		expect(write).not.toHaveBeenCalled();
	});

	it("rejects bodies with extra secret-bearing fields or invalid UTF-8", async () => {
		const write = vi.fn();
		const secretBody = JSON.stringify({ ...VALID_REPORT, message: `privateKey=0x${"a".repeat(64)}` });
		const secretResponse = await handleClientErrorReport(createReportRequest(secretBody), {
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
			write,
		});
		const invalidUtf8Response = await handleClientErrorReport(createReportRequest(new Uint8Array([0xff])), {
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
			write,
		});

		expect(secretResponse.status).toBe(400);
		expect(invalidUtf8Response.status).toBe(400);
		expect(write).not.toHaveBeenCalled();
	});

	it("accepts only allowlisted legal status reasons", async () => {
		const write = vi.fn();
		const legalReport: ClientErrorReport = {
			...VALID_REPORT,
			kind: "legal_status_check",
			legalReason: "network",
		};
		const validResponse = await handleClientErrorReport(createReportRequest(JSON.stringify(legalReport)), {
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
			write,
		});
		const invalidResponse = await handleClientErrorReport(
			createReportRequest(JSON.stringify({ ...legalReport, legalReason: "private_upstream_message" })),
			{
				rateLimiter: createErrorReportRateLimiter(5, 60_000),
				write,
			},
		);

		expect(validResponse.status).toBe(202);
		expect(invalidResponse.status).toBe(400);
		expect(write).toHaveBeenCalledOnce();
		expect(write).toHaveBeenCalledWith(expect.objectContaining(legalReport));
	});

	it("stores classified deposit submission failures and rejects raw provider details", async () => {
		const write = vi.fn();
		const report: ClientErrorReport = {
			...VALID_REPORT,
			kind: "deposit_submission",
			depositStage: "before_source_hash",
			depositReason: "paymaster",
		};
		const options = { write, rateLimiter: createErrorReportRateLimiter(5, 60_000) };
		const accepted = await handleClientErrorReport(createReportRequest(JSON.stringify(report)), options);
		const rejected = await handleClientErrorReport(
			createReportRequest(JSON.stringify({ ...report, depositReason: "upstream raw response" })),
			options,
		);
		expect(accepted.status).toBe(202);
		expect(rejected.status).toBe(400);
		expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(report));
	});

	it("rejects oversized streamed and declared bodies", async () => {
		const oversizedBody = "x".repeat(CLIENT_ERROR_REPORT_MAX_BYTES + 1);
		const streamed = await handleClientErrorReport(createReportRequest(oversizedBody), {
			rateLimiter: createErrorReportRateLimiter(5, 60_000),
		});
		const declared = await handleClientErrorReport(
			createReportRequest("{}", "https://sairn.ai", {
				"content-length": String(CLIENT_ERROR_REPORT_MAX_BYTES + 1),
			}),
			{ rateLimiter: createErrorReportRateLimiter(5, 60_000) },
		);

		expect(streamed.status).toBe(413);
		expect(declared.status).toBe(413);
	});

	it("limits one client address before it can spend the shared budget", async () => {
		const options = {
			now: () => 1000,
			rateLimiter: createErrorReportRateLimiter(3, 60_000),
			clientRateLimiter: createFixedWindowIpLimiter({ limit: 1, windowMs: 60_000, maxEntries: 10 }),
			resolveClientIp: (request: Request) => request.headers.get("x-test-ip") ?? undefined,
			write: vi.fn(),
		};
		const body = JSON.stringify(VALID_REPORT);

		const first = await handleClientErrorReport(
			createReportRequest(body, undefined, { "x-test-ip": "10.0.0.1" }),
			options,
		);
		const second = await handleClientErrorReport(
			createReportRequest(body, undefined, { "x-test-ip": "10.0.0.1" }),
			options,
		);
		const other = await handleClientErrorReport(
			createReportRequest(body, undefined, { "x-test-ip": "10.0.0.2" }),
			options,
		);
		const anonymous = await handleClientErrorReport(createReportRequest(body), options);

		expect(first.status).toBe(202);
		expect(second.status).toBe(429);
		expect(second.headers.get("retry-after")).toBe("60");
		expect(other.status).toBe(202);
		expect(anonymous.status).toBe(202);
		expect(options.write).toHaveBeenCalledTimes(3);
	});

	it("counts every address of one IPv6 /64 against the same client budget", async () => {
		const options = {
			now: () => 1000,
			rateLimiter: createErrorReportRateLimiter(1_000, 60_000),
			clientRateLimiter: createFixedWindowIpLimiter({ limit: 2, windowMs: 60_000, maxEntries: 100 }),
			resolveClientIp: (request: Request) => request.headers.get("x-test-ip") ?? undefined,
			write: vi.fn(),
		};
		const body = JSON.stringify(VALID_REPORT);
		const send = (ip: string) =>
			handleClientErrorReport(createReportRequest(body, undefined, { "x-test-ip": ip }), options);

		const first = await send("2001:db8:1:2::1");
		const second = await send("2001:db8:1:2::2");
		const third = await send("2001:db8:1:2::3");
		const otherNetwork = await send("2001:db8:1:3::1");

		expect([first.status, second.status, third.status]).toEqual([202, 202, 429]);
		expect(third.headers.get("retry-after")).toBe("60");
		expect(otherNetwork.status).toBe(202);
		expect(options.write).toHaveBeenCalledTimes(3);
	});

	it("keys an IPv4-mapped IPv6 address as its IPv4 address and keeps IPv4 clients apart", async () => {
		const options = {
			now: () => 1000,
			rateLimiter: createErrorReportRateLimiter(1_000, 60_000),
			clientRateLimiter: createFixedWindowIpLimiter({ limit: 1, windowMs: 60_000, maxEntries: 100 }),
			resolveClientIp: (request: Request) => request.headers.get("x-test-ip") ?? undefined,
			write: vi.fn(),
		};
		const body = JSON.stringify(VALID_REPORT);
		const send = (ip: string) =>
			handleClientErrorReport(createReportRequest(body, undefined, { "x-test-ip": ip }), options);

		const ipv4 = await send("198.51.100.7");
		const mapped = await send("::ffff:198.51.100.7");
		const neighbour = await send("198.51.100.8");

		expect([ipv4.status, mapped.status, neighbour.status]).toEqual([202, 429, 202]);
		expect(options.write).toHaveBeenCalledTimes(2);
	});

	it("applies a fixed-window server rate limit on top of the per-client budget", async () => {
		const limiter = createErrorReportRateLimiter(1, 60_000);
		const options = { now: () => 1000, rateLimiter: limiter, write: vi.fn() };

		const first = await handleClientErrorReport(createReportRequest(JSON.stringify(VALID_REPORT)), options);
		const second = await handleClientErrorReport(createReportRequest(JSON.stringify(VALID_REPORT)), options);

		expect(first.status).toBe(202);
		expect(second.status).toBe(429);
		expect(second.headers.get("retry-after")).toBe("59");
	});
});
