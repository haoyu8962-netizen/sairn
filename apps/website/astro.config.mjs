import { defineConfig, fontProviders } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import brand from "../../brand/brand.json" with { type: "json" };
import { publication } from "./integrations/publication.mjs";
import { markdownConfig } from "./markdown-options.mjs";

// Latin subset only (plan §6), the same range Fontsource ships for its latin files.
const LATIN_UNICODE_RANGE = [
	"U+0000-00FF",
	"U+0131",
	"U+0152-0153",
	"U+02BB-02BC",
	"U+02C6",
	"U+02DA",
	"U+02DC",
	"U+0304",
	"U+0308",
	"U+0329",
	"U+2000-206F",
	"U+20AC",
	"U+2122",
	"U+2191",
	"U+2193",
	"U+2212",
	"U+2215",
	"U+FEFF",
	"U+FFFD",
];

// Hyperliquid's public API is the only remote origin the pages talk to: REST for the live numbers and the
// WebSocket for the Open Book. Everything else is served from this origin.
const CSP_DIRECTIVES = [
	"default-src 'self'",
	"connect-src 'self' https://api.hyperliquid.xyz wss://api.hyperliquid.xyz",
	"img-src 'self' data:",
	"media-src 'self'",
	"font-src 'self'",
];

export default defineConfig({
	site: `https://${brand.domains.primary.apex}`,
	output: "static",
	// Astro 7 strips whitespace by JSX rules by default; the templates rely on HTML whitespace between inline
	// elements and text on separate lines ("risk. Risk disclosure"), so keep the HTML-aware compression.
	compressHTML: true,
	// The fonts come from the installed Fontsource packages, read from node_modules at build time, so the build
	// needs no network. Plex Sans blocks briefly and is preloaded (Base.astro), as in the terminal, so headings never
	// repaint in a fallback; Plex Mono is not preloaded and swaps, and its 600-unit advance matches the monospace stack.
	// Generated fallback metrics stay off: Astro 7.4.2 writes the metric-matched fallback face (local Arial or Courier
	// New) without the subset's unicode-range, so it would take over every glyph outside the latin files (the → of
	// every link, the ▲▼ of the 24h changes) instead of the system font that draws them today.
	// Plex Sans lists no generic family: src/styles/locale-fonts.css appends them to `--font-sans` after each page
	// language's system fonts, which could otherwise only come after `system-ui` and `sans-serif`.
	fonts: [
		{
			provider: fontProviders.local(),
			name: "IBM Plex Sans Variable",
			cssVariable: "--font-plex-sans",
			fallbacks: ["IBM Plex Sans"],
			optimizedFallbacks: false,
			options: {
				variants: [
					{
						src: ["@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2"],
						weight: "100 700",
						style: "normal",
						display: "block",
						unicodeRange: LATIN_UNICODE_RANGE,
					},
				],
			},
		},
		{
			provider: fontProviders.local(),
			name: "IBM Plex Mono",
			cssVariable: "--font-plex-mono",
			fallbacks: ["ui-monospace", "SF Mono", "Menlo", "Consolas", "monospace"],
			optimizedFallbacks: false,
			options: {
				variants: [
					{
						src: ["@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2"],
						weight: 400,
						style: "normal",
						display: "swap",
						unicodeRange: LATIN_UNICODE_RANGE,
					},
				],
			},
		},
	],
	// A <meta http-equiv="content-security-policy"> on every page: Astro hashes the scripts and styles it emits
	// into script-src and style-src. A meta policy cannot carry frame-ancestors, report-to or sandbox; those belong
	// in the CloudFront response-headers policy (plan §8).
	security: {
		csp: {
			directives: CSP_DIRECTIVES,
		},
	},
	// One copy of the Markdown settings, which the content checker renders drafts with too (markdown-options.mjs).
	// Shiki writes inline style attributes, which the CSP above blocks, so there is no highlighter: the legal pages
	// and the blog have no code blocks, and .prose-body styles a plain <pre> if one appears. The processor is Astro's
	// own Sätteri processor with one plugin that makes an article or a term with raw HTML fail the build.
	markdown: markdownConfig(),
	// The sitemaps are endpoints under src/pages/ that read the page registry (shared contract §8), not an
	// integration; /blog/ stays out because the existing-page provider registers it as not indexable.
	// publication() writes the release manifests and runs the build steps of build-steps/ after every other
	// integration has written its files, and the object manifest last.
	integrations: [publication()],
	// Two routes that generate the same URL fail the build (Astro 7.4.2 only warns by default and keeps the first).
	// Every route takes its pages by page.provider (shared contract §15), so a collision is a registry or route bug,
	// never something to ship: B's fixture route and C's or D's routes could otherwise both claim /learn/<slug>/.
	prerenderConflictBehavior: "error",
	vite: {
		plugins: [tailwindcss()],
	},
});
