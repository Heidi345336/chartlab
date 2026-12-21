import type { Candle } from "@chartlab/contract";

/** Candles <-> flat Float64Array (time, open, high, low, close, spread). Compact for storage and worker transfer. */
export function pack(cs: readonly Candle[]): Float64Array {
  const a = new Float64Array(cs.length * 6);
  cs.forEach((c, i) => { const j = i * 6; a[j] = c.time; a[j + 1] = c.open; a[j + 2] = c.high; a[j + 3] = c.low; a[j + 4] = c.close; a[j + 5] = c.spread; });
  return a;
}
export function unpack(a: Float64Array): Candle[] {
  const out: Candle[] = new Array(a.length / 6);
  for (let i = 0, j = 0; j < a.length; i++, j += 6) out[i] = { time: a[j]!, open: a[j + 1]!, high: a[j + 2]!, low: a[j + 3]!, close: a[j + 4]!, spread: a[j + 5]! };
  return out;
}
