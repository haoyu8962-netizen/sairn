import { createContext, useContext } from "react";
import type { UseMarketsInfoReturn } from "./useMarketsInfo";

export const MarketsInfoContext = createContext<UseMarketsInfoReturn | null>(null);

export function useMarketsInfoContext(): UseMarketsInfoReturn {
	const context = useContext(MarketsInfoContext);
	if (!context) {
		throw new Error("useMarketsInfoContext must be used within a MarketsInfoProvider");
	}
	return context;
}
