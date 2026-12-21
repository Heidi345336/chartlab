import { TIMEFRAME_SECONDS, type Candle, type Timeframe } from "@chartlab/contract";

/** Builds higher-timeframe candles from M1 candles (sorted by time). Spread = average of the source bars. */
export function aggregate(m1: readonly Candle[], tf: Timeframe): Candle[] {
  if (tf === "M1") return m1.slice();
  const sec = TIMEFRAME_SECONDS[tf];
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let spreadSum = 0, n = 0;
  for (const c of m1) {
    const bucket = Math.floor(c.time / sec) * sec;
    if (!cur || cur.time !== bucket) {
      if (cur) { cur.spread = spreadSum / n; out.push(cur); }
      cur = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close, spread: 0 };
      spreadSum = 0; n = 0;
    } else {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
    }
    spreadSum += c.spread; n++;
  }
  if (cur) { cur.spread = spreadSum / n; out.push(cur); }
  return out;
}
