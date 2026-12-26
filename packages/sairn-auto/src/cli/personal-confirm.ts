import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";

/** A constant system script, no shell, no account in argv. Only a click on the non-default button accepts. */
const DIALOG = `ObjC.import("Foundation");
function run() {
 const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
 const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input,$.NSUTF8StringEncoding));
 const app=Application.currentApplication();
 app.includeStandardAdditions=true;
 const result=app.displayDialog(text, {withTitle:"Sairn · 本人核对",buttons:["取消","确认本次操作"],defaultButton:"取消",cancelButton:"取消",givingUpAfter:29});
 return (!result.gaveUp && result.buttonReturned==="确认本次操作")?"yes":"no";
}`;

export function confirmDialog(description: string, signal: AbortSignal): Promise<boolean> {
	return new Promise((resolve) => {
		if (signal.aborted) {
			resolve(false);
			return;
		}
		const processDialog = execFile(
			"/usr/bin/osascript",
			["-l", "JavaScript", "-e", DIALOG],
			{ signal, timeout: 30_000, maxBuffer: 1024 },
			(error, stdout) => resolve(!signal.aborted && !error && stdout.trim() === "yes"),
		);
		processDialog.stdin?.on("error", () => resolve(false));
		processDialog.stdin?.end(description);
	});
}

/** The word needed for this prompt never crosses the executor socket. */
export class TerminalConfirmation {
	readonly #write: (text: string) => void;
	#answer?: (text: string) => void;
	constructor(write: (text: string) => void) {
		this.#write = write;
	}
	async ask(description: string, signal: AbortSignal): Promise<boolean> {
		if (this.#answer || signal.aborted) return false;
		const code = randomUUID().slice(0, 8);
		return new Promise<boolean>((resolve) => {
			const finish = (text: string) => {
				signal.removeEventListener("abort", cancel);
				this.#answer = undefined;
				resolve(!signal.aborted && text === `yes ${code}`);
			};
			const cancel = () => finish("");
			signal.addEventListener("abort", cancel, { once: true });
			this.#answer = finish;
			this.#write(`\n${description}\n本人同意请在 30 秒内输入 yes ${code}，其他输入取消。`);
		});
	}
	answer(line: string) {
		if (!this.#answer) return false;
		this.#answer(line);
		return true;
	}
}
