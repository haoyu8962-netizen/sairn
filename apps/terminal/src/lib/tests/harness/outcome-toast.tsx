import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Publish = (title: ReactNode, ...options: unknown[]) => unknown;

interface Notices {
	error: Publish;
	success: Publish;
	warning: Publish;
}

/** The text a notice shows in the language and number format that are active now. */
export function outcomeToastText(content: ReactNode): string {
	const host = document.createElement("div");
	host.innerHTML = renderToStaticMarkup(<I18nProvider i18n={i18n}>{content}</I18nProvider>);
	return host.textContent ?? "";
}

/** `accountOutcomeToast` for a dialog test: each title reaches `notices` as the text it shows when it is published. */
export function withRenderedTitles(notices: Notices): Notices {
	return {
		error: (title, ...options) => notices.error(outcomeToastText(title), ...options),
		success: (title, ...options) => notices.success(outcomeToastText(title), ...options),
		warning: (title, ...options) => notices.warning(outcomeToastText(title), ...options),
	};
}
