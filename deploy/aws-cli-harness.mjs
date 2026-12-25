// Runs our commands through the installed AWS CLI against a server on this machine (ADR 0056: no test reaches another
// one). A stand-in for the CLI takes whatever it is given; only the CLI itself shows that it accepts a command and what
// it then sends.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const hasAwsCli = /^aws-cli\/2/.test(spawnSync("aws", ["--version"], { encoding: "utf8" }).stdout ?? "");

/** The operation is in a header, in the form or in the path, as the service's protocol has it. */
const SERVER = `
const { appendFileSync, readFileSync } = require("node:fs");
const [answersFile, requestsFile] = process.argv.slice(1);
const answers = JSON.parse(readFileSync(answersFile, "utf8"));
const server = require("node:http").createServer(async (request, response) => {
	const chunks = [];
	for await (const chunk of request) chunks.push(chunk);
	let body = Buffer.concat(chunks);
	if (request.headers["content-encoding"] === "gzip") body = require("node:zlib").gunzipSync(body);
	body = body.toString("utf8");
	const target = request.headers["x-amz-target"];
	const form = Object.fromEntries(new URLSearchParams(body));
	const operation = target ? target.split(".").at(-1) : (form.Action ?? request.method + " " + request.url.split("?")[0]);
	appendFileSync(requestsFile, JSON.stringify({ operation, input: target ? JSON.parse(body || "{}") : form }) + "\\n");
	const list = answers[operation] ?? [{ status: 400, body: "no answer prepared for " + operation }];
	const answer = list.length > 1 ? list.shift() : list[0];
	if (answer.isLost) return request.socket.destroy();
	const text = typeof answer === "string" || answer.status ? (answer.body ?? answer) : JSON.stringify(answer);
	response.writeHead(answer.status ?? 200, { "content-type": target ? "application/x-amz-json-1.1" : "text/xml" });
	response.end(text);
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));`;

/**
 * `answers` maps an operation to what is answered: an object as JSON, a string as it is, an array one after another, and
 * `{ isLost: true }` not at all. `attempts` is how often the CLI asks; 3 is what it does unless it is told otherwise.
 */
export async function withAwsCli(answers, run, { attempts = 1 } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "aws-cli-harness-"));
	const file = (name, content) => {
		writeFileSync(join(directory, name), content);
		return join(directory, name);
	};
	const lists = Object.fromEntries(Object.entries(answers).map(([operation, answer]) => [operation, Array.isArray(answer) ? answer : [answer]]));
	const requests = file("requests", "");
	const server = spawn(process.execPath, ["-e", SERVER, file("answers", JSON.stringify(lists)), requests], { stdio: ["ignore", "pipe", "inherit"] });
	try {
		const [port] = await once(server.stdout, "data");
		const env = {
			PATH: process.env.PATH,
			HOME: directory,
			TMPDIR: directory,
			AWS_CONFIG_FILE: file("config", "[profile test]\nregion = us-east-1\n"),
			AWS_SHARED_CREDENTIALS_FILE: file("credentials", "[test]\naws_access_key_id = example\naws_secret_access_key = example\n"),
			AWS_EC2_METADATA_DISABLED: "true",
			AWS_MAX_ATTEMPTS: String(attempts),
			AWS_ENDPOINT_URL: `http://127.0.0.1:${String(port).trim()}`,
		};
		const read = () => readFileSync(requests, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
		return await run({ env, read });
	} finally {
		server.kill();
		rmSync(directory, { recursive: true });
	}
}

/** What the query protocol answers: the fields of one result as XML. */
export const xmlAnswer = (operation, inner = "") => `<${operation}Response><${operation}Result>${inner}</${operation}Result><ResponseMetadata><RequestId>1</RequestId></ResponseMetadata></${operation}Response>`;
export const xmlError = (code, message = "x") => ({ status: 400, body: `<ErrorResponse><Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error><RequestId>1</RequestId></ErrorResponse>` });
