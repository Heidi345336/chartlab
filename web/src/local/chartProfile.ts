// The chart a person saved with "Save chart", kept in this browser (localStorage) so it is there next visit.
import type { IndicatorSpec, Timeframe } from "@chartlab/contract";
import type { Drawing } from "../drawings.js";

export interface ChartProfile {
  symbol: string;
  tf: Timeframe;
  specs: IndicatorSpec[];
  /** Ids of indicators that are switched off. */
  hidden: string[];
  drawingsBySymbol: Record<string, Drawing[]>;
  showNews: boolean;
  /** When it was saved (ms). */
  saved: number;
}

const KEY = "chartlab.profile";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The saved chart, or null when nothing is saved (or it can't be read). */
export function loadChartProfile(): ChartProfile | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!isObj(v) || typeof v.symbol !== "string" || typeof v.tf !== "string" || !Array.isArray(v.specs) || !isObj(v.drawingsBySymbol)) return null;
    return {
      symbol: v.symbol, tf: v.tf as Timeframe,
      specs: v.specs as IndicatorSpec[], hidden: Array.isArray(v.hidden) ? v.hidden.filter((x): x is string => typeof x === "string") : [],
      drawingsBySymbol: v.drawingsBySymbol as Record<string, Drawing[]>, showNews: v.showNews !== false,
      saved: typeof v.saved === "number" ? v.saved : 0,
    };
  } catch { return null; }
}

/** Saves the chart in this browser. Throws when the browser's storage is full or blocked. */
export function saveChartProfile(p: ChartProfile): void { localStorage.setItem(KEY, JSON.stringify(p)); }
