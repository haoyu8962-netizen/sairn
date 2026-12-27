import { afterEach, describe, expect, it, vi } from "vitest";
import { createLambdaHandler, type LambdaEnvironment, type LambdaFunctionUrlEvent } from "@/edge/lambda-handler";
import { CLIENT_ERROR_KINDS, type ClientErrorKind } from "@/lib/error-reporting/report";
import { CRASH_KINDS, FILTERS, GEO_OUTAGES, WEB_LOG_GROUP } from "../../../../../deploy/alerts/config.mjs";
import { matches } from "../../../../../deploy/alerts/pattern.mjs";
import { throughConsole } from "../../../../../deploy/alerts/samples.mjs";

const filters = FILTERS.filter(({ group }) => group === WEB_LOG_GROUP);
const ORIGIN = "https://app.sairn.ai";

function matchedBy(line: string) {
	return filters.filter(({ pattern }) => matches(pattern, line)).map(({ id }) => id);
}

/** The lines the API function writes for one request, as Lambda stores what goes through the console. */
async function linesOf(
	event: Partial<LambdaFunctionUrlEvent>,
	environment: Partial<LambdaEnvironment> = {},
	times = 1,
) {
	const lines: string[] = [];
	vi.spyOn(console, "warn").mockImplementation((line: string) => lines.push(throughConsole("WARN", line)));
	vi.spyOn(console, "error").mockImplementation((line: string) => lines.push(throughConsole("ERROR", line)));
	const handler = createLambdaHandler({
		development: false,
		ipdataApiKey: () => "test-key",
		publicOrigin: ORIGIN,
		trustViewerAddress: false,
		now: () => 1_000,
		fetch: vi.fn(async () =>
			Response.json({
				country_code: "GB",
				region_code: "ENG",
				threat: { is_anonymous: false, is_proxy: false, is_tor: false },
			}),
		) as never,
		...environment,
	});
	for (let index = 0; index < times; index += 1) {
		await handler({
			rawPath: "/api/geo",
			headers: {},
			requestContext: { http: { method: "GET", sourceIp: `198.51.100.${index}` } },
			...event,
		});
	}
	return lines;
}

function report(kind: ClientErrorKind, sent: Record<string, unknown> = {}) {
	const body = {
		schema: 1,
		kind,
		category: "runtime",
		errorName: "TypeError",
		route: "trade",
		frames: ["asset:10:2"],
		componentFrames: ["source:20:4"],
		...sent,
	};
	return {
		rawPath: "/api/client-error-report",
		headers: { origin: ORIGIN, "content-type": "application/json", "sec-fetch-site": "same-origin" },
		requestContext: { http: { method: "POST", sourceIp: "198.51.100.7" } },
		body: JSON.stringify(body),
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

/** An alarm whose filter matches nothing stays silent for ever (ADR 0072), so the filters run on real lines here. */
describe("alert filters on the lines the website's API function writes", () => {
	const answer = (body: unknown, status = 200) => ({ fetch: (async () => Response.json(body, { status })) as never });

	it.each([
		["provider_error", answer({}, 500)],
		["invalid_response", answer({ unexpected: true })],
		["missing_config", { ipdataApiKey: () => undefined }],
	])("a failed region check is counted: %s", async (reason, environment) => {
		const lines = await linesOf({}, environment);
		expect(lines).toHaveLength(1);
		expect(matchedBy(lines[0])).toEqual([`GeoOutages:${reason}`]);
	});

	it("a region check without a caller's address is counted", async () => {
		const lines = await linesOf({ requestContext: { http: { method: "GET" } } });
		expect(lines.map(matchedBy)).toEqual([["GeoOutages:missing_ip"]]);
	});

	it("a network that asks too often is counted apart, because it hits nobody else", async () => {
		const lines = await linesOf({}, answer({}, 500), 40);
		const counted = new Set(lines.flatMap(matchedBy));
		expect([...counted].sort()).toEqual(["GeoBudget", "GeoOutages:provider_error"]);
	});

	it("a request the function could not answer is counted", async () => {
		const ipdataApiKey = () => {
			throw new Error("unexpected");
		};
		const lines = await linesOf({}, { ipdataApiKey });
		expect(lines.map(matchedBy)).toEqual([["WebFailures"]]);
	});

	it("a crash of the page is counted, a step back to another data feed is not", async () => {
		const others = CLIENT_ERROR_KINDS.filter((kind) => !CRASH_KINDS.includes(kind));
		expect(others).toEqual([
			"react_recoverable",
			"orderbook_l2_fallback",
			"market_ctxs_compact_fallback",
			"market_ctxs_fast_fallback",
			"legal_status_check",
			"deposit_submission",
		]);
		for (const kind of CRASH_KINDS as ClientErrorKind[]) {
			const lines = await linesOf(report(kind));
			expect(lines.map(matchedBy)).toEqual([[`BrowserCrashes:${kind}`]]);
			vi.restoreAllMocks();
		}
		const recovered = await linesOf(report("react_recoverable"));
		expect(recovered).toHaveLength(1);
		expect(matchedBy(recovered[0])).toEqual([]);
	});

	it("a page cannot send a word that another alarm looks for", async () => {
		const words = filters.flatMap(({ pattern }) => [...pattern.matchAll(/"([^"]+)"/g)].map(([, word]) => word));
		expect(words.filter((word) => word.length <= 8 || !word.includes("_"))).toEqual([]);

		const named = { clientRelease: "cloudfront-2026-12-26-p49", frames: ["asset:DRp9MhCU:1:423764"] };
		expect((await linesOf(report("react_recoverable", named))).map(matchedBy)).toEqual([[]]);
		vi.restoreAllMocks();
		for (const forged of [{ clientRelease: "api_handler_failure" }, { frames: ["asset:api_handler_failure:1:1"] }]) {
			expect(await linesOf(report("react_recoverable", forged))).toEqual([]);
			vi.restoreAllMocks();
		}
	});

	it("an answered request writes nothing", async () => {
		expect(await linesOf({})).toEqual([]);
		expect(GEO_OUTAGES).toHaveLength(4);
	});
});
