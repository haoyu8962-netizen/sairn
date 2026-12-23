import { acquireInstanceLock } from "../../journal/instance-lock.ts";

// Takes the lock without keeping a reference to it, makes garbage until collections have run, and waits to be killed.
const [path, mode] = process.argv.slice(2);
try {
	acquireInstanceLock(path);
	for (let round = 0; mode === "pressure" && round < 300; round += 1) new Array(200_000).fill(round).map(String);
	globalThis.gc?.();
	process.stdout.write("held\n");
	setInterval(() => undefined, 1_000);
} catch (error) {
	process.stdout.write(`${error instanceof Error ? error.name : "failed"}\n`);
}
