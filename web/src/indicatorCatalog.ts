import type { IndicatorKind, IndicatorSpec } from "@chartlab/contract";

export interface CatalogEntry { kind: IndicatorKind; name: string; short: string; description: string; period: number; mult?: number }

export const CATALOG: CatalogEntry[] = [
  { kind: "EMA", name: "Exponential Moving Average", short: "EMA", description: "Average that reacts faster to recent prices. Trend direction and dynamic support/resistance.", period: 20 },
  { kind: "SMA", name: "Simple Moving Average", short: "SMA", description: "Plain average of the last N closes. Slower, smoother trend line.", period: 50 },
  { kind: "BB", name: "Bollinger Bands", short: "BB", description: "Moving average with bands at N standard deviations. Shows volatility and stretched prices.", period: 20, mult: 2 },
  { kind: "RSI", name: "Relative Strength Index", short: "RSI", description: "Momentum from 0 to 100. Above 70 often overbought, below 30 oversold.", period: 14 },
  { kind: "LEVELS", name: "Candle Levels (prev / current OHLC)", short: "Levels", description: "Open, high, low and close of the previous and current candle of a timeframe you pick, e.g. yesterday's high and low. Choose which lines to show.", period: 1 },
  { kind: "ATR", name: "Average True Range", short: "ATR", description: "Average bar size. Used for stop distances and position sizing.", period: 14 },
];

export const COLORS = ["#f0b90b", "#4f8cff", "#e040fb", "#00bcd4", "#ff9800", "#8bc34a", "#ff5252"];

export function newSpec(e: CatalogEntry, existing: IndicatorSpec[]): IndicatorSpec {
  return { id: `${e.kind}-${Date.now()}`, kind: e.kind, period: e.period, ...(e.kind === "LEVELS" ? { levelsTf: "D1" as const, levels: ["pH" as const, "pL" as const] } : {}), color: COLORS[existing.length % COLORS.length]!, ...(e.mult !== undefined ? { mult: e.mult } : {}) };
}

export const label = (s: IndicatorSpec) => s.kind === "LEVELS" ? `Levels ${s.levelsTf ?? "D1"}` : `${s.kind} ${s.period}${s.kind === "BB" ? `, ${s.mult ?? 2}` : ""}`;
