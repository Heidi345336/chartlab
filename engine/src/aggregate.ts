import { TIMEFRAME_SECONDS, type Candle, type Timeframe } from "@chartlab/contract";

const SUNDAY_OFFSET = 3 * 86400; // 1970-01-01 was a Thursday; +3 days = Sunday

/** Start time of the bar that contains t. Weeks start Sunday 00:00 UTC (FX/gold weekly open); months on the 1st. */
export function bucketStart(t: number, tf: Timeframe): number {
  if (tf === "MN1") { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
  if (tf === "W1") return Math.floor((t - SUNDAY_OFFSET) / 604800) * 604800 + SUNDAY_OFFSET;
  const sec = TIMEFRAME_SECONDS[tf];
  return Math.floor(t / sec) * sec;
}

/** Builds higher-timeframe candles from M1 candles (sorted by time). Spread = average of the source bars. */
export function aggregate(m1: readonly Candle[], tf: Timeframe): Candle[] {
  if (tf === "M1") return m1.slice();
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let spreadSum = 0, n = 0;
  for (const c of m1) {
    const bucket = bucketStart(c.time, tf);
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
