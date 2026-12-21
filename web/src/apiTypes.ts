import type {
  BacktestRequest, BacktestResult, BotInfo, NewsEvent, CandlesResponse, IndicatorResult, IndicatorsRequest, RunSummary, SymbolInfo, Timeframe,
} from "@chartlab/contract";

export type SymbolEntry = SymbolInfo & { baseTimeframe: Timeframe; timeframes: Timeframe[]; sample?: boolean };

/** What the UI needs. Two implementations: the local server, or fully in the browser (hosted site). */
export interface Api {
  mode: "server" | "browser";
  symbols(): Promise<SymbolEntry[]>;
  candles(symbol: string, tf: Timeframe, limit: number, to?: number): Promise<CandlesResponse>;
  indicators(req: IndicatorsRequest): Promise<IndicatorResult[]>;
  bots(): Promise<BotInfo[]>;
  runBacktest(req: BacktestRequest): Promise<BacktestResult>;
  runs(): Promise<RunSummary[]>;
  run(id: string): Promise<BacktestResult>;
  news(symbol: string, from: number, to: number): Promise<NewsEvent[]>;
  importCsv(symbol: string, tf: Timeframe, file: File): Promise<SymbolInfo>;
}
