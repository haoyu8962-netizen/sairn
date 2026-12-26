const MAX_LENGTH = 300;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** Text from outside as one short line, so that it can neither fill a screen nor redraw it. */
export function shortLine(value: string): string {
	if (typeof value !== "string") return "unspecified";
	const line = value.replace(CONTROL_CHARACTERS, " ");
	return line.length > MAX_LENGTH ? `${line.slice(0, MAX_LENGTH)}…` : line;
}
