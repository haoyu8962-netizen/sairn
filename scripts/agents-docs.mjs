import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIRECTORY = "docs/agents";
const README_LINE_LIMIT = 150;
const STALE_AFTER_DAYS = 30;
const DAY_MS = 86_400_000;

const CHECKED_AT = /^> 核对于：(\d{4}-\d{2}-\d{2})\b/m;
const LIVE_RELEASE = /线上版本：`cloudfront-\d{4}-\d{2}-\d{2}-p(\d+)`/;
const ROLLED_BACK_FROM = /线上版本：`[^`]+`（从 p(\d+) 回滚）/;
const RELEASE_RECORD = /^\d{4}-\d{2}-\d{2}-cloudfront-release-p(\d+)\.md$/;
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;
const CODE_PATH = /`((?:apps|packages|docs|deploy|scripts)\/[^`\s*<>]+)`/g;
const ADR_NUMBER = /ADR (\d{4})/g;

function headingAnchors(text) {
	const seen = new Map();
	return new Set(
		text
			.replace(/^```[\s\S]*?^```/gm, "")
			.split("\n")
			.filter((line) => /^#{1,6} /.test(line))
			.map((line) => {
				const slug = line
					.replace(/^#+ /, "")
					.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
					.trim()
					.toLowerCase()
					.replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "")
					.replaceAll(" ", "-");
				const count = seen.get(slug) ?? 0;
				seen.set(slug, count + 1);
				return count === 0 ? slug : `${slug}-${count}`;
			}),
	);
}

function linkProblem(root, file, target) {
	if (/^[a-z]+:/.test(target)) return null;
	const [path, anchor] = target.split("#");
	const resolved = path === "" ? file : posix.normalize(posix.join(DIRECTORY, decodeURIComponent(path)));
	if (resolved.startsWith("../")) return `leaves the repository: ${target}`;
	if (!existsSync(join(root, resolved))) return `missing file: ${target}`;
	if (anchor === undefined) return null;
	if (!resolved.endsWith(".md")) return `anchor into a file that is not Markdown: ${target}`;
	const anchors = headingAnchors(readFileSync(join(root, resolved), "utf8"));
	return anchors.has(decodeURIComponent(anchor)) ? null : `missing heading: ${target}`;
}

/** Checks what docs/agents/ points to and that its status page names the newest recorded release. */
export function checkAgentsDocs(root, now = new Date()) {
	const errors = [];
	const warnings = [];
	const pages = readdirSync(join(root, DIRECTORY)).filter((name) => name.endsWith(".md"));
	if (!pages.includes("README.md")) return { errors: [`${DIRECTORY}/README.md: missing`], warnings };
	const adrs = new Set(readdirSync(join(root, "docs/adr")).map((name) => name.slice(0, 4)));

	for (const name of pages) {
		const file = `${DIRECTORY}/${name}`;
		const text = readFileSync(join(root, file), "utf8");
		for (const [, target] of text.matchAll(LINK)) {
			const problem = linkProblem(root, file, target);
			if (problem) errors.push(`${file}: ${problem}`);
		}
		for (const [, path] of text.matchAll(CODE_PATH)) {
			const exists = existsSync(join(root, path)) && (!path.endsWith("/") || statSync(join(root, path)).isDirectory());
			if (!exists) errors.push(`${file}: missing path: ${path}`);
		}
		for (const [, number] of text.matchAll(ADR_NUMBER)) {
			if (!adrs.has(number)) errors.push(`${file}: missing ADR ${number}`);
		}
		const checkedAt = text.match(CHECKED_AT)?.[1];
		const checkedTime = checkedAt === undefined ? Number.NaN : Date.parse(`${checkedAt}T00:00:00Z`);
		if (Number.isNaN(checkedTime)) errors.push(`${file}: needs a "> 核对于：YYYY-MM-DD" line`);
		else if (now.getTime() - checkedTime > STALE_AFTER_DAYS * DAY_MS) {
			warnings.push(`${file}: last checked on ${checkedAt}, more than ${STALE_AFTER_DAYS} days ago`);
		}
	}

	const readme = readFileSync(join(root, DIRECTORY, "README.md"), "utf8");
	const lineCount = readme.trimEnd().split("\n").length;
	if (lineCount > README_LINE_LIMIT) {
		errors.push(`${DIRECTORY}/README.md: ${lineCount} lines, the limit is ${README_LINE_LIMIT}`);
	}
	const stated = readme.match(LIVE_RELEASE)?.[1];
	const recorded = readdirSync(join(root, "docs/work-memory/sessions")).flatMap((name) => {
		const release = name.match(RELEASE_RECORD)?.[1];
		return release === undefined ? [] : [Number(release)];
	});
	const newest = Math.max(...recorded);
	const rolledBackFrom = Number(readme.match(ROLLED_BACK_FROM)?.[1]);
	if (stated === undefined) errors.push(`${DIRECTORY}/README.md: needs "线上版本：\`cloudfront-<date>-p<N>\`"`);
	else if (recorded.length > 0 && Number(stated) !== newest && rolledBackFrom !== newest) {
		errors.push(`${DIRECTORY}/README.md: says p${stated} is live, the newest release record is p${newest}`);
	}
	return { errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const { errors, warnings } = checkAgentsDocs(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
	for (const warning of warnings) console.warn(`Warning: ${warning}`);
	for (const error of errors) console.error(error);
	if (errors.length > 0) process.exitCode = 1;
	else console.log(`${DIRECTORY}: paths, headings, ADR numbers and the live release are consistent.`);
}
