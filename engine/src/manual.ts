// Manual trading for replay mode: one position at a time, filled at the current bar's close.
// Same rules as the backtester: prices are bid, ask = bid + spread; SL wins if SL and TP are hit in one bar; gaps fill at the open.
import type { Candle, Side, Trade } from "@chartlab/contract";

export interface ManualPosition { side: Side; entryTime: number; entryPrice: number; sl: number; tp: number | null; risk: number; entryIndex: number }
export interface ManualCosts { spread: number; commission: number }

/** Opens at the close of `bar`, with a stop `stopDist` away and a target `tpR` times the risk. */
export function openManual(side: Side, bar: Candle, index: number, stopDist: number, tpR: number, costs: ManualCosts): ManualPosition {
  const entryPrice = side === "long" ? bar.close + costs.spread : bar.close;
  const sl = side === "long" ? entryPrice - stopDist : entryPrice + stopDist;
  const tp = tpR > 0 ? (side === "long" ? entryPrice + stopDist * tpR : entryPrice - stopDist * tpR) : null;
  return { side, entryTime: bar.time, entryPrice, sl, tp, risk: stopDist, entryIndex: index };
}

function close(p: ManualPosition, id: number, bar: Candle, index: number, exitPrice: number, reason: Trade["exitReason"], costs: ManualCosts): Trade {
  const pnl = (p.side === "long" ? exitPrice - p.entryPrice : p.entryPrice - exitPrice) - costs.commission;
  return { id, side: p.side, entryTime: p.entryTime, entryPrice: p.entryPrice, exitTime: bar.time, exitPrice, sl: p.sl, tp: p.tp,
    exitReason: reason, r: p.risk > 0 ? pnl / p.risk : 0, pnl, bars: index - p.entryIndex };
}

/** Checks a new bar against the stop and target. Returns the closed trade, or null if still open. */
export function stepManual(p: ManualPosition, id: number, bar: Candle, index: number, costs: ManualCosts): Trade | null {
  if (p.side === "long") {
    // Long exits on the bid.
    if (bar.low <= p.sl) return close(p, id, bar, index, Math.min(bar.open, p.sl), "sl", costs);
    if (p.tp !== null && bar.high >= p.tp) return close(p, id, bar, index, Math.max(bar.open, p.tp), "tp", costs);
  } else {
    // Short exits on the ask.
    const hi = bar.high + costs.spread, lo = bar.low + costs.spread, op = bar.open + costs.spread;
    if (hi >= p.sl) return close(p, id, bar, index, Math.max(op, p.sl), "sl", costs);
    if (p.tp !== null && lo <= p.tp) return close(p, id, bar, index, Math.min(op, p.tp), "tp", costs);
  }
  return null;
}

/** Closes at the bar's close (the user pressed Close). */
export function closeManual(p: ManualPosition, id: number, bar: Candle, index: number, costs: ManualCosts): Trade {
  return close(p, id, bar, index, p.side === "long" ? bar.close : bar.close + costs.spread, "close", costs);
}

/** Open result in R at the bar's close. */
export function openR(p: ManualPosition, bar: Candle, costs: ManualCosts): number {
  const exit = p.side === "long" ? bar.close : bar.close + costs.spread;
  const pnl = (p.side === "long" ? exit - p.entryPrice : p.entryPrice - exit) - costs.commission;
  return p.risk > 0 ? pnl / p.risk : 0;
}
