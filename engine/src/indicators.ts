import type { Candle, IndicatorResult, IndicatorSpec } from "@chartlab/contract";

type Series = (number | null)[];

export function sma(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder ATR. */
export function atr(candles: readonly Candle[], period: number): Series {
  const out: Series = new Array(candles.length).fill(null);
  let prev = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const pc = i > 0 ? candles[i - 1]!.close : c.close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    if (i < period) {
      prev += tr;
      if (i === period - 1) { prev /= period; out[i] = prev; }
    } else {
      prev = (prev * (period - 1) + tr) / period;
      out[i] = prev;
    }
  }
  return out;
}

/** Wilder RSI. */
export function rsi(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  const val = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  out[period] = val();
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = val();
  }
  return out;
}

export function bollinger(values: readonly number[], period: number, mult: number): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(values, period);
  const upper: Series = new Array(values.length).fill(null);
  const lower: Series = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const m = mid[i]!;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j]! - m) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { mid, upper, lower };
}

export function computeIndicator(candles: readonly Candle[], spec: IndicatorSpec): IndicatorResult {
  const closes = candles.map((c) => c.close);
  const p = Math.max(1, Math.floor(spec.period));
  switch (spec.kind) {
    case "EMA": return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [{ name: `EMA ${p}`, values: ema(closes, p) }] };
    case "SMA": return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [{ name: `SMA ${p}`, values: sma(closes, p) }] };
    case "ATR": return { id: spec.id, kind: spec.kind, pane: "separate", lines: [{ name: `ATR ${p}`, values: atr(candles, p) }] };
    case "RSI": return { id: spec.id, kind: spec.kind, pane: "separate", lines: [{ name: `RSI ${p}`, values: rsi(closes, p) }] };
    case "BB": {
      const b = bollinger(closes, p, spec.mult ?? 2);
      return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [
        { name: "BB upper", values: b.upper }, { name: "BB mid", values: b.mid }, { name: "BB lower", values: b.lower },
      ] };
    }
  }
}
