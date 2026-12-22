import type {
  BotContext, BotDefinition, Candle, CostSettings, ExitReason, OrderRequest, Position, SetupNote, Side, Trade,
} from "@chartlab/contract";
import { atr, ema, rsi, sma } from "./indicators.js";

/*
 Fill model (documented so results can be trusted):
 - Candle prices are BID. Ask = bid + spread. Longs enter at ask and exit at bid; shorts the reverse.
 - onBar(i) runs after bar i closes. Orders placed there are processed from bar i+1.
 - Market orders fill at bar i+1 open (+ slippage against you).
 - Stop orders fill when price trades through them; a gap past the price fills at the open.
 - Limit orders fill at the limit price, or at the open if it gaps better.
 - SL and TP are checked every bar including the entry bar. If both are hit in one bar, SL is assumed (conservative).
 - One position at a time. New orders while in a position are ignored.
 - Commission (round trip) is charged per trade. R = P&L / initial risk (entry to SL).
*/

interface Pending {
  side: Side;
  type: "market" | "stop" | "limit";
  price: number | null;
  req: OrderRequest;
  placedIndex: number;
}

interface OpenPos extends Position {
  entryIndex: number;
  risk: number;
  /** The stop the trade opened with (sl may move later). */
  sl0: number;
}

export interface EngineResult {
  trades: Trade[];
  equityR: number[];
  setups: SetupNote[];
}

export function runBacktest(
  candles: readonly Candle[],
  bot: BotDefinition,
  inputs: Record<string, number>,
  costs: CostSettings,
): EngineResult {
  const closes = candles.map((c) => c.close);
  const cache = new Map<string, (number | null)[]>();
  const series = (key: string, make: () => (number | null)[]) => {
    let s = cache.get(key);
    if (!s) { s = make(); cache.set(key, s); }
    return s;
  };

  const trades: Trade[] = [];
  const setups: SetupNote[] = [];
  const equityR: number[] = [];
  let pos: OpenPos | null = null;
  let pending: Pending[] = [];
  let closeRequested = false;
  let eq = 0;

  const spreadAt = (c: Candle) => (costs.useBarSpread ? c.spread : costs.fixedSpread);

  const closePos = (price: number, time: number, index: number, reason: ExitReason) => {
    if (!pos) return;
    const raw = pos.side === "long" ? price - pos.entryPrice : pos.entryPrice - price;
    const pnl = raw - costs.commission;
    const r = pnl / pos.risk;
    trades.push({
      id: trades.length + 1, side: pos.side, entryTime: pos.entryTime, entryPrice: pos.entryPrice,
      exitTime: time, exitPrice: price, sl: pos.sl0, tp: pos.tp, exitReason: reason, r, pnl,
      bars: index - pos.entryIndex + 1, ...(pos.tag !== undefined ? { tag: pos.tag } : {}),
    });
    eq += r;
    equityR.push(eq);
    pos = null;
  };

  const open = (p: Pending, fill: number, c: Candle, index: number): boolean => {
    const { req, side } = p;
    let sl: number;
    if (req.sl !== undefined) sl = req.sl;
    else if (req.slDistance !== undefined) sl = side === "long" ? fill - req.slDistance : fill + req.slDistance;
    else return false;
    const risk = side === "long" ? fill - sl : sl - fill;
    if (!(risk > 0)) return false; // SL on the wrong side: reject the order
    let tp: number | null = null;
    if (req.tp !== undefined) tp = req.tp;
    else if (req.tpR !== undefined) tp = side === "long" ? fill + req.tpR * risk : fill - req.tpR * risk;
    pos = {
      side, entryTime: c.time, entryPrice: fill, sl, sl0: sl, tp, entryIndex: index, risk,
      ...(req.tag !== undefined ? { tag: req.tag } : {}),
    };
    return true;
  };

  /** Checks SL/TP of the open position against bar c. */
  const checkExits = (c: Candle, index: number) => {
    if (!pos) return;
    const sp = spreadAt(c);
    if (pos.side === "long") {
      if (c.low <= pos.sl) { closePos(Math.min(pos.sl, c.open) - costs.slippage, c.time, index, "sl"); return; }
      if (pos.tp !== null && c.high >= pos.tp) closePos(Math.max(pos.tp, index === pos.entryIndex ? pos.tp : c.open), c.time, index, "tp");
    } else {
      const askHigh = c.high + sp, askLow = c.low + sp, askOpen = c.open + sp;
      if (askHigh >= pos.sl) { closePos(Math.max(pos.sl, askOpen) + costs.slippage, c.time, index, "sl"); return; }
      if (pos.tp !== null && askLow <= pos.tp) closePos(Math.min(pos.tp, index === pos.entryIndex ? pos.tp : askOpen), c.time, index, "tp");
    }
  };

  /** Tries to fill pending orders on bar c. Returns true if one filled. */
  const tryFill = (c: Candle, index: number) => {
    if (pos) return;
    const sp = spreadAt(c);
    const askOpen = c.open + sp, askHigh = c.high + sp, askLow = c.low + sp;
    const keep: Pending[] = [];
    for (const p of pending) {
      if (pos) { keep.push(p); continue; }
      const exp = p.req.expiryBars;
      if (exp !== undefined && index - p.placedIndex > exp) continue;
      let fill: number | null = null;
      if (p.type === "market") {
        fill = p.side === "long" ? askOpen + costs.slippage : c.open - costs.slippage;
      } else if (p.type === "stop" && p.price !== null) {
        if (p.side === "long" && askHigh >= p.price) fill = Math.max(p.price, askOpen) + costs.slippage;
        if (p.side === "short" && c.low <= p.price) fill = Math.min(p.price, c.open) - costs.slippage;
      } else if (p.type === "limit" && p.price !== null) {
        if (p.side === "long" && askLow <= p.price) fill = Math.min(p.price, askOpen);
        if (p.side === "short" && c.high >= p.price) fill = Math.max(p.price, c.open);
      }
      if (fill === null) { keep.push(p); continue; }
      if (!open(p, fill, c, index)) continue; // invalid order dropped
    }
    pending = pos ? [] : keep; // one position at a time: other pending orders are cancelled on fill
  };

  const get = (s: (number | null)[], i: number) => (i >= 0 && i < s.length ? s[i] ?? null : null);

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;

    // 1) Act on what the bot asked for at the previous close.
    const held = pos as OpenPos | null;
    if (closeRequested && held) closePos(held.side === "long" ? c.open : c.open + spreadAt(c), c.time, i, "close");
    closeRequested = false;
    tryFill(c, i);
    // 2) Stops and targets during this bar.
    checkExits(c, i);

    // 3) Bot sees the closed bar.
    const place = (side: Side) => (req: OrderRequest) => {
      if (pos && !closeRequested) return; // closing this bar? then a new order may follow (a reversal)
      const type = req.type ?? "market";
      pending.push({ side, type, price: req.price ?? null, req, placedIndex: i });
    };
    const ctx: BotContext<Record<string, number>> = {
      inputs, index: i, candles, bar: c,
      get position() { return pos ? { side: pos.side, entryTime: pos.entryTime, entryPrice: pos.entryPrice, sl: pos.sl, tp: pos.tp, ...(pos.tag !== undefined ? { tag: pos.tag } : {}) } : null; },
      get pendingOrders() { return pending.length; },
      ema: (p, back = 0) => get(series(`ema${p}`, () => ema(closes, p)), i - back),
      sma: (p, back = 0) => get(series(`sma${p}`, () => sma(closes, p)), i - back),
      atr: (p, back = 0) => get(series(`atr${p}`, () => atr(candles, p)), i - back),
      rsi: (p, back = 0) => get(series(`rsi${p}`, () => rsi(closes, p)), i - back),
      crossOver: (a, b) => { const a0 = a(0), b0 = b(0), a1 = a(1), b1 = b(1); return a0 !== null && b0 !== null && a1 !== null && b1 !== null && a0 > b0 && a1 <= b1; },
      crossUnder: (a, b) => { const a0 = a(0), b0 = b(0), a1 = a(1), b1 = b(1); return a0 !== null && b0 !== null && a1 !== null && b1 !== null && a0 < b0 && a1 >= b1; },
      buy: place("long"),
      sell: place("short"),
      close: () => { closeRequested = true; },
      moveStop: (p) => { if (pos && Number.isFinite(p) && (pos.side === "long" ? p < c.close : p > c.close)) pos.sl = p; },
      cancelPending: () => { pending = []; },
      note: (text, kind = "setup", price) => { if (setups.length < 20000) setups.push({ time: c.time, text, kind, ...(price !== undefined ? { price } : {}) }); },
    };
    bot.onBar(ctx);
  }

  const last = candles[candles.length - 1];
  const endPos = pos as OpenPos | null;
  if (endPos && last) {
    const p: OpenPos = endPos;
    closePos(p.side === "long" ? last.close : last.close + spreadAt(last), last.time, candles.length - 1, "end");
  }
  return { trades, equityR, setups };
}
