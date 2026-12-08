import { i18n } from "@lingui/core";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { EstablishConnectionModal } from "@/components/trade/components/establish-connection-modal";
import { LegalAcceptanceModal } from "@/components/trade/components/legal-acceptance-modal";
import { WalletModal } from "@/components/trade/components/wallet-modal";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages as en } from "@/locales/en/messages.po";
import { messages as es } from "@/locales/es/messages.po";
import { messages as fr } from "@/locales/fr/messages.po";
import { messages as hi } from "@/locales/hi/messages.po";
import { messages as id } from "@/locales/id/messages.po";
import { messages as ja } from "@/locales/ja/messages.po";
import { messages as ko } from "@/locales/ko/messages.po";
import { messages as pt } from "@/locales/pt/messages.po";
import { messages as ru } from "@/locales/ru/messages.po";
import { messages as tr } from "@/locales/tr/messages.po";
import { messages as vi } from "@/locales/vi/messages.po";
import { messages as zh } from "@/locales/zh/messages.po";
import { messages as zhTW } from "@/locales/zh-TW/messages.po";
import { PwaInstallProvider } from "@/providers/pwa-install";
import { useGlobalSettingsActions, useTheme } from "@/stores/use-global-settings-store";
import { emitQrValue, getRegisterCalls, setRegistration } from "./connection-dialog-shift.browser";
import "./account-tables.css";

const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };
type Surface = "wallet" | "establish" | "legal";

interface FixtureApi {
	setWalletOpen: (open: boolean) => void;
	setLegal: (next: { state?: "required" | "submitting"; error?: boolean }) => void;
	setRegistration: typeof setRegistration;
	emitQrValue: typeof emitQrValue;
	getRegisterCalls: typeof getRegisterCalls;
	setLocale: (locale: string) => void;
}

declare global {
	interface Window {
		__connectionFixture: FixtureApi;
	}
}

const params = new URLSearchParams(location.search);
const surface = (params.get("surface") ?? "wallet") as Surface;

function activateLocale(locale: string) {
	if (!Object.hasOwn(catalogs, locale)) throw new Error(`Fixture has no catalog for ${locale}`);
	i18n.loadAndActivate({ locale, messages: catalogs[locale as keyof typeof catalogs] });
	document.documentElement.lang = locale;
	document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
}

function Fixture() {
	const requestedTheme = params.get("theme") === "light" ? "light" : "dark";
	const theme = useTheme();
	const { setTheme } = useGlobalSettingsActions();
	useEffect(() => {
		setTheme(requestedTheme);
	}, [setTheme, requestedTheme]);
	const [walletOpen, setWalletOpen] = useState(params.get("open") === "1");
	const [legal, setLegalState] = useState<{ state: "required" | "submitting"; error: boolean }>({
		state: "required",
		error: false,
	});
	window.__connectionFixture = {
		setWalletOpen,
		setLegal: (next) =>
			setLegalState((previous) => ({ state: next.state ?? previous.state, error: next.error ?? previous.error })),
		setRegistration,
		emitQrValue,
		getRegisterCalls,
		setLocale: activateLocale,
	};
	if (theme !== requestedTheme) return null;
	return (
		<div className="min-h-svh bg-background text-fg" data-fixture-ready={surface}>
			{surface === "wallet" ? <WalletModal open={walletOpen} onOpenChange={setWalletOpen} /> : null}
			{surface === "establish" ? (
				<EstablishConnectionModal onClose={() => undefined} onConnected={() => undefined} />
			) : null}
			{surface === "legal" ? (
				<LegalAcceptanceModal
					state={legal.state}
					acceptanceError={legal.error ? new Error("Fixture rejection") : null}
					onAccept={() => Promise.reject(new Error("Fixture never signs"))}
					onRetryStatus={() => Promise.resolve()}
					onRetryWalletSetup={() => undefined}
					onResetAcceptance={() => undefined}
				/>
			) : null}
		</div>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
activateLocale(params.get("locale") ?? "en");
const router = createRouter({
	routeTree: createRootRoute({
		component: () => (
			<PwaInstallProvider>
				<Fixture />
			</PwaInstallProvider>
		),
	}),
	history: createMemoryHistory({ initialEntries: ["/"] }),
});
createI18nRoot(root).render(<RouterProvider router={router} />);
