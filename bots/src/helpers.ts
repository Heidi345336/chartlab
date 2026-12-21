import type { Candle } from "@chartlab/contract";

/**
 * Broker server time as used by the AutoBot research (FTMO MT5): UTC+2, or UTC+3 while US summer time runs
 * (second Sunday of March to first Sunday of November). Weeks, sessions and H4 candles follow this clock.
 */
export function serverOffset(t: number): number {
  const y = new Date(t * 1000).getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = Date.UTC(y, month, 1) / 1000;
    const dow = new Date(first * 1000).getUTCDay();
    return first + (((7 - dow) % 7) + 7 * (n - 1)) * 86400;
  };
  return t >= nthSunday(2, 2) && t < nthSunday(10, 1) ? 3 * 3600 : 2 * 3600;
}
/** Server-clock hour (0-23) and weekday (0 = Sunday). */
export function serverClock(t: number): { hour: number; weekday: number } {
  const d = new Date((t + serverOffset(t)) * 1000);
  return { hour: d.getUTCHours(), weekday: d.getUTCDay() };
}
/** Server-clock week number (weeks start Monday 00:00 server time). */
export function serverWeek(t: number): number {
  return Math.floor(((t + serverOffset(t)) / 86400 + 3) / 7);
}

/** Candles of a higher timeframe built from the chart's candles, plus how many of them had closed by each chart bar. */
export interface HigherTf { bars: Candle[]; closedBy: Int32Array }
const htfCache = new WeakMap<readonly Candle[], Map<number, HigherTf>>();

/** Aggregates the chart's candles into `seconds`-long candles on the server clock. A candle counts as closed once a chart bar of the next one appears or the chart bar ends at its boundary. */
export function higherTf(candles: readonly Candle[], seconds: number, chartSeconds: number): HigherTf {
  let byTf = htfCache.get(candles);
  if (!byTf) { byTf = new Map(); htfCache.set(candles, byTf); }
  const hit = byTf.get(seconds);
  if (hit) return hit;
  const bars: Candle[] = [];
  const closedBy = new Int32Array(candles.length);
  let key = NaN;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const k = Math.floor((c.time + serverOffset(c.time)) / seconds);
    if (k !== key) { bars.push({ ...c, time: k * seconds - serverOffset(c.time) }); key = k; }
    else { const b = bars[bars.length - 1]!; b.high = Math.max(b.high, c.high); b.low = Math.min(b.low, c.low); b.close = c.close; b.spread = c.spread; }
    // Closed when this chart bar ends exactly at the boundary; otherwise only the previous ones are closed.
    const endsAt = Math.floor((c.time + chartSeconds + serverOffset(c.time)) / seconds) !== k;
    closedBy[i] = endsAt ? bars.length : bars.length - 1;
  }
  const out = { bars, closedBy };
  byTf.set(seconds, out);
  return out;
}

/** EMA of closes over a bar list (first value seeded with the SMA, like MT5). */
export function emaSeries(bars: readonly Candle[], period: number): Float64Array {
  const out = new Float64Array(bars.length).fill(NaN);
  if (bars.length < period) return out;
  let s = 0;
  for (let i = 0; i < period; i++) s += bars[i]!.close;
  out[period - 1] = s / period;
  const k = 2 / (period + 1);
  for (let i = period; i < bars.length; i++) out[i] = bars[i]!.close * k + out[i - 1]! * (1 - k);
  return out;
}
/** ATR as MT5's iATR computes it: simple average of the true range. */
export function atrSeries(bars: readonly Candle[], period: number): Float64Array {
  const out = new Float64Array(bars.length).fill(NaN);
  const tr = bars.map((b, i) => (i === 0 ? b.high - b.low : Math.max(b.high, bars[i - 1]!.close) - Math.min(b.low, bars[i - 1]!.close)));
  let s = 0;
  for (let i = 0; i < bars.length; i++) {
    s += tr[i]!;
    if (i >= period) s -= tr[i - period]!;
    if (i >= period - 1) out[i] = s / period;
  }
  return out;
}

/** Per-run state for a bot: fresh for each new candle set, and reset if a run starts over. */
export function runState<S>(make: () => S) {
  const cache = new WeakMap<readonly Candle[], { s: S; last: number }>();
  return (candles: readonly Candle[], index: number): S => {
    let e = cache.get(candles);
    if (!e || index <= e.last - 1 || index === 0) { e = { s: make(), last: index }; cache.set(candles, e); }
    e.last = index;
    return e.s;
  };
}

/** Seconds per chart bar, from the two most recent bars (the smallest gap seen in the last few). */
export function chartSeconds(candles: readonly Candle[], index: number): number {
  let best = Infinity;
  for (let i = Math.max(1, index - 5); i <= index; i++) best = Math.min(best, candles[i]!.time - candles[i - 1]!.time);
  return Number.isFinite(best) && best > 0 ? best : 60;
}
