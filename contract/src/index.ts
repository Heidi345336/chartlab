// Shared contract between engine, bots, server and web. Types only (plus the tiny defineBot helper).

export type Timeframe = "M1" | "M5" | "M15" | "M30" | "H1" | "H4" | "D1" | "W1" | "MN1";
export const TIMEFRAMES: readonly Timeframe[] = ["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1"];
export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400,
  /** W1 and MN1 bars follow the calendar (weeks start Sunday 00:00 UTC); these are nominal lengths for ordering and hold times. */
  W1: 604800, MN1: 2629800,
};

/** One bar. time = bar open, unix seconds UTC. spread in price units. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  spread: number;
}

// ---------- Indicators ----------
export type IndicatorKind = "EMA" | "SMA" | "ATR" | "RSI" | "BB" | "LEVELS";
/** Candle levels lines: p = previous candle, c = current candle; O/H/L/C. */
export type LevelCode = "pO" | "pH" | "pL" | "pC" | "cO" | "cH" | "cL" | "cC";
export const LEVEL_CODES: readonly LevelCode[] = ["pO", "pH", "pL", "pC", "cO", "cH", "cL", "cC"];
export interface IndicatorSpec {
  id: string;
  kind: IndicatorKind;
  period: number;
  /** Bollinger width in standard deviations (BB only). */
  mult?: number;
  color?: string;
  /** Candle levels: the timeframe whose candles are measured (LEVELS only). */
  levelsTf?: Timeframe;
  /** Candle levels: which lines are shown (LEVELS only). */
  levels?: LevelCode[];
}
/** Lines of an indicator; values aligned with candles, null while warming up. */
export interface IndicatorResult {
  id: string;
  kind: IndicatorKind;
  pane: "overlay" | "separate";
  lines: { name: string; values: (number | null)[]; color?: string; dashed?: boolean; step?: boolean }[];
}

// ---------- Bot API ----------
export type Side = "long" | "short";
export type OrderType = "market" | "stop" | "limit";

export interface OrderRequest {
  type?: OrderType;
  /** Entry price for stop/limit orders. */
  price?: number;
  /** Absolute stop-loss price, or slDistance in price units. One is required. */
  sl?: number;
  slDistance?: number;
  /** Absolute take-profit price, or a multiple of the risk (R). */
  tp?: number;
  tpR?: number;
  /** Pending orders expire after this many bars (default: never). */
  expiryBars?: number;
  tag?: string;
}

export interface Position {
  side: Side;
  entryTime: number;
  entryPrice: number;
  sl: number;
  tp: number | null;
  tag?: string;
}

export interface BotContext<I extends Record<string, number>> {
  inputs: I;
  /** Index of the current (just closed) bar. */
  index: number;
  candles: readonly Candle[];
  bar: Candle;
  position: Position | null;
  pendingOrders: number;
  /** Indicator values at the current bar (cached per period). */
  ema(period: number, back?: number): number | null;
  sma(period: number, back?: number): number | null;
  atr(period: number, back?: number): number | null;
  rsi(period: number, back?: number): number | null;
  /** True when series a crossed above b on this bar. */
  crossOver(a: (back: number) => number | null, b: (back: number) => number | null): boolean;
  crossUnder(a: (back: number) => number | null, b: (back: number) => number | null): boolean;
  buy(order: OrderRequest): void;
  sell(order: OrderRequest): void;
  close(): void;
  /** Moves the open position's stop (break-even, trailing). Ignored if the price is on the wrong side of the last close. Applies from the next bar. */
  moveStop(price: number): void;
  cancelPending(): void;
  /** Logs a setup step (shown on the chart and in the Setups list). kind: "setup" (default), "order" or "skip". */
  note(text: string, kind?: SetupKind, price?: number): void;
}

export interface BotDefinition<I extends Record<string, number> = Record<string, number>> {
  id: string;
  name: string;
  description: string;
  inputs: I;
  /** The setup rules in plain words, shown on the chart while this bot is selected. */
  rules?: string[];
  /** Called once per closed bar. Orders placed here fill from the next bar on. */
  onBar(ctx: BotContext<I>): void;
}

export function defineBot<I extends Record<string, number>>(def: BotDefinition<I>): BotDefinition<I> {
  return def;
}

/** A step a bot logged while finding a setup. time = the bar it was logged on. */
export type SetupKind = "setup" | "order" | "skip";
export interface SetupNote { time: number; text: string; kind: SetupKind; price?: number }

// ---------- Backtest ----------
export interface CostSettings {
  /** Use each bar's recorded spread when true; otherwise fixedSpread. */
  useBarSpread: boolean;
  fixedSpread: number;
  /** Commission per trade, in price units (round trip). */
  commission: number;
  /** Extra slippage on market and stop fills, price units. */
  slippage: number;
}

export interface BacktestRequest {
  symbol: string;
  timeframe: Timeframe;
  botId: string;
  /** Code of a user's own bot (when botId is not a built-in bot). */
  code?: string;
  inputs: Record<string, number>;
  from?: number;
  to?: number;
  costs: CostSettings;
}

export type ExitReason = "sl" | "tp" | "close" | "end";

export interface Trade {
  id: number;
  side: Side;
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  sl: number;
  tp: number | null;
  exitReason: ExitReason;
  /** Result in R (risk = entry-to-SL distance), after costs. */
  r: number;
  /** Price-unit P&L per 1 unit, after costs. */
  pnl: number;
  bars: number;
  tag?: string;
}

export interface YearStats {
  year: number;
  trades: number;
  winRate: number;
  netR: number;
}

export interface Metrics {
  trades: number;
  winRate: number;
  netR: number;
  profitFactor: number | null;
  maxDrawdownR: number;
  worstLosingStreak: number;
  avgR: number;
  avgHoldBars: number;
  avgHoldHours: number;
  netRWithoutTop10: number;
  byYear: YearStats[];
}

export interface BacktestResult {
  id: string;
  createdAt: number;
  request: BacktestRequest;
  botName: string;
  bars: number;
  trades: Trade[];
  metrics: Metrics;
  /** Cumulative R after each trade. */
  equityR: number[];
  /** Setup steps the bot logged (bots that call ctx.note). */
  setups?: SetupNote[];
}

// ---------- API ----------
export interface SymbolInfo {
  symbol: string;
  firstTime: number;
  lastTime: number;
  bars: number;
}

export interface CandlesResponse {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  /** True if older bars exist before the first returned one. */
  hasMore: boolean;
}

export interface IndicatorsRequest {
  symbol: string;
  timeframe: Timeframe;
  to?: number;
  limit: number;
  specs: IndicatorSpec[];
}

export interface BotInfo {
  id: string;
  name: string;
  description: string;
  inputs: Record<string, number>;
  rules?: string[];
}

export interface RunSummary {
  id: string;
  createdAt: number;
  botName: string;
  symbol: string;
  timeframe: Timeframe;
  trades: number;
  netR: number;
}

/** Economic calendar event. time = release time, unix seconds UTC. */
export interface NewsEvent {
  time: number;
  currency: string;
  impact: string;
  title: string;
}

export interface ApiError {
  error: string;
}
