import { silenceConsole } from "./log.ts";

/**
 * Imported first by `index.ts`, so the console is silent before `@sairn/agent` and its dependencies are evaluated and
 * anything they print while they initialise is dropped too.
 */
silenceConsole();
