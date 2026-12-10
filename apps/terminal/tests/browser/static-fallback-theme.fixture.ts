import { getBootstrapEntryWatchdogScript, renderBootstrapErrorPage } from "@/lib/bootstrap-error-page";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme-color";

// Renders the real startup failure page (client renderer or the shell's watchdog script) after the real
// theme bootstrap, or the page as it was before it followed the theme (`mode=baseline`, hand-copied from
// the previous constants) as the dark reference.

const BASELINE_STYLES = {
	container:
		"min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0F1A1F;color:#fff;font-family:system-ui,sans-serif;text-align:center",
	heading: "margin:0 0 8px;font-size:16px",
	description: "margin:0 0 16px;color:#aab4b9;font-size:13px",
	button: "border:0;border-radius:6px;padding:8px 12px;background:#86E5D3;color:#08090D;font:inherit;cursor:pointer",
};

declare global {
	interface Window {
		__staticFallbackReady?: boolean;
	}
}

function renderBaseline() {
	const main = document.createElement("main");
	main.setAttribute("data-terminal-bootstrap-error", "");
	main.lang = "en";
	main.dir = "ltr";
	main.style.cssText = BASELINE_STYLES.container;
	const content = document.createElement("div");
	content.setAttribute("role", "alert");
	const heading = document.createElement("h1");
	heading.textContent = "Something went wrong";
	heading.style.cssText = BASELINE_STYLES.heading;
	const description = document.createElement("p");
	description.textContent = "The terminal could not start safely. Reload it before trading.";
	description.style.cssText = BASELINE_STYLES.description;
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = "Reload terminal";
	button.style.cssText = BASELINE_STYLES.button;
	content.append(heading, description, button);
	main.append(content);
	document.body.replaceChildren(main);
	button.focus();
}

function waitForFailurePage(): Promise<void> {
	return new Promise((resolve) => {
		const check = () => {
			if (document.querySelector("[data-terminal-bootstrap-error]")) resolve();
			else requestAnimationFrame(check);
		};
		check();
	});
}

async function main() {
	const params = new URLSearchParams(window.location.search);
	if (params.get("bootstrap") !== "0") new Function(THEME_BOOTSTRAP_SCRIPT)();
	const mode = params.get("mode") ?? "client";
	if (mode === "baseline") {
		document.documentElement.classList.remove("light", "dark");
		renderBaseline();
	} else if (mode === "watchdog") {
		new Function(getBootstrapEntryWatchdogScript())();
		const entry = document.createElement("script");
		entry.type = "module";
		entry.src = "/static-fallback-theme-missing-entry.js";
		document.body.append(entry);
		await waitForFailurePage();
	} else {
		renderBootstrapErrorPage({ onReload: () => {} });
	}
	window.__staticFallbackReady = true;
}

void main();
