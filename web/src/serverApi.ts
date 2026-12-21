import type { NewsEvent, BacktestResult, BotInfo, CandlesResponse, IndicatorResult, RunSummary, SymbolInfo } from "@chartlab/contract";
import type { Api, SymbolEntry } from "./apiTypes.js";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(url, init); } catch { throw new Error("Can't reach the ChartLab server. Is its window still open?"); }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return body as T;
}
const post = <T>(url: string, data: unknown) => call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

export const serverApi: Api = {
  mode: "server",
  symbols: () => call<SymbolEntry[]>("/api/symbols"),
  candles: (symbol, tf, limit, to) =>
    call<CandlesResponse>(`/api/candles?${new URLSearchParams({ symbol, timeframe: tf, limit: String(limit), ...(to !== undefined ? { to: String(to) } : {}) })}`),
  indicators: (req) => post<IndicatorResult[]>("/api/indicators", req),
  bots: () => call<BotInfo[]>("/api/bots"),
  runBacktest: (req) => post<BacktestResult>("/api/backtests", req),
  runs: () => call<RunSummary[]>("/api/backtests"),
  run: (id) => call<BacktestResult>(`/api/backtests/${encodeURIComponent(id)}`),
  news: (symbol, from, to) => call<NewsEvent[]>(`/api/news?${new URLSearchParams({ symbol, from: String(from), to: String(to) })}`),
  importCsv: (symbol, tf, file) =>
    call<SymbolInfo>(`/api/import?${new URLSearchParams({ symbol, timeframe: tf })}`, { method: "POST", headers: { "Content-Type": "text/csv" }, body: file }),
};
