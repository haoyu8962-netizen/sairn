// Keep every desktop position metric in a dedicated column at compact table density.
export const POSITION_TABLE_MIN_WIDTH = 1380;

export const POSITION_TABLE_COLUMNS = [
	{ id: "market", width: 150 },
	{ id: "size", width: 112 },
	{ id: "positionValue", width: 132 },
	{ id: "entryPrice", width: 106 },
	{ id: "markPrice", width: 106 },
	{ id: "pnl", width: 144 },
	{ id: "liquidation", width: 104 },
	{ id: "tpsl", width: 100 },
	{ id: "margin", width: 116 },
	{ id: "funding", width: 78 },
	{ id: "actions", width: 232 },
] as const;

export const positionTableHeaderClass = "bg-surface [&_tr]:border-stroke-weak [&_tr]:border-t-0";

export const positionTableBodyClass = "[&_tr]:border-0";

export const positionTableRowClass = "group/position-row";

export const positionTableHeadClass =
	"sticky top-0 z-2 h-[33px] whitespace-nowrap bg-surface px-[7px] py-0 text-right text-2xs leading-4 font-semibold normal-case tracking-normal text-market-close-subtle [&_button]:scroll-ms-[4px] [&_button]:scroll-me-[236px]";

export const positionTableStickyActionsHeadClass = "end-0 z-3 text-end [&_button]:scroll-me-0";

export const positionTableCellClass =
	"h-14 whitespace-nowrap px-[7px] py-2 text-right text-xs leading-4 [&_button]:scroll-mt-[37px] [&_button]:scroll-mb-[4px] [&_button]:scroll-ms-[4px] [&_button]:scroll-me-[236px]";

export const positionTableStickyActionsCellClass =
	"sticky end-0 z-1 bg-surface group-hover/position-row:bg-linear-to-r group-hover/position-row:from-fill-hover group-hover/position-row:to-fill-hover [&_button]:scroll-me-0";

export const positionTableInlineActionClass =
	"inline-flex h-[26px] min-h-0 items-center rounded-[4px] px-0.5 py-0 text-xs leading-4 font-semibold text-market-close-success transition-colors duration-[120ms] not-aria-disabled:hover:bg-market-close-hover not-aria-disabled:hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-market-close-subtle disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:text-market-close-subtle aria-disabled:opacity-50";
