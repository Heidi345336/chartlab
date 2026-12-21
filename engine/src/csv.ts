import type { Candle } from "@chartlab/contract";

/**
 * Parses candle CSV/TSV. Accepts a header row with time/date, open, high, low, close and optional spread,
 * or headerless rows in the same order. Time may be unix seconds/ms, ISO, "YYYY.MM.DD HH:MM[:SS]",
 * or separate date and time columns (MT5 export). All times are taken as UTC.
 */
export function parseCandleCsv(text: string): Candle[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) throw new Error("The file is empty.");
  const delim = lines[0]!.includes("\t") ? "\t" : lines[0]!.includes(";") ? ";" : ",";
  const split = (l: string) => l.split(delim).map((s) => s.trim().replace(/^"|"$/g, "").replace(/^<|>$/g, "").toLowerCase());

  const first = split(lines[0]!);
  const hasHeader = first.some((h) => /[a-z]/.test(h) && !/^\d{4}[-./]/.test(h));
  let idx = { date: 0, time: -1, open: 1, high: 2, low: 3, close: 4, spread: -1 };
  if (hasHeader) {
    const find = (...names: string[]) => first.findIndex((h) => names.includes(h));
    const date = find("date", "datetime", "timestamp", "time", "t");
    const timeCol = find("time");
    idx = {
      date, time: timeCol !== -1 && timeCol !== date ? timeCol : -1,
      open: find("open", "o"), high: find("high", "h"), low: find("low", "l"), close: find("close", "c"),
      spread: find("spread", "spread_px"),
    };
    if (idx.date < 0 || idx.open < 0 || idx.high < 0 || idx.low < 0 || idx.close < 0) {
      throw new Error("Couldn't find the columns. The header needs time (or date), open, high, low and close.");
    }
  }

  const out: Candle[] = [];
  for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
    const raw = lines[i]!.split(delim).map((s) => s.trim().replace(/^"|"$/g, ""));
    const timeText = idx.time >= 0 ? `${raw[idx.date]} ${raw[idx.time]}` : raw[idx.date] ?? "";
    const time = parseTime(timeText);
    const open = Number(raw[idx.open]), high = Number(raw[idx.high]), low = Number(raw[idx.low]), close = Number(raw[idx.close]);
    if (time === null || ![open, high, low, close].every(Number.isFinite)) {
      throw new Error(`Line ${i + 1} couldn't be read: "${lines[i]!.slice(0, 80)}"`);
    }
    const spread = idx.spread >= 0 ? Number(raw[idx.spread]) : 0;
    out.push({ time, open, high, low, close, spread: Number.isFinite(spread) ? spread : 0 });
  }
  out.sort((a, b) => a.time - b.time);
  return cleanCandles(out.filter((c, i) => i === 0 || c.time !== out[i - 1]!.time));
}

/**
 * Drops broken bars: non-positive or inconsistent prices, and isolated spikes (a bar more than 20% away
 * from both neighbours while the neighbours agree with each other). Real moves persist; feed errors don't.
 */
export function cleanCandles(cs: readonly Candle[]): Candle[] {
  const ok = cs.filter((c) => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 && c.high >= c.low);
  const far = (a: number, b: number) => Math.abs(a - b) / b > 0.2;
  return ok.filter((c, i) => {
    const prev = ok[i - 1], next = ok[i + 1];
    if (!prev || !next) return true;
    return !(far(c.close, prev.close) && far(c.close, next.close) && !far(next.close, prev.close));
  });
}

function parseTime(s: string): number | null {
  const t = s.trim();
  if (/^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    return n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
  }
  const m = /^(\d{4})[-./](\d{2})[-./](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (!m) return null;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) / 1000;
}

/** Merges two candle lists; b wins on equal times. Result sorted by time. */
export function mergeCandles(a: readonly Candle[], b: readonly Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of a) map.set(c.time, c);
  for (const c of b) map.set(c.time, c);
  return [...map.values()].sort((x, y) => x.time - y.time);
}

/** Index just after the last candle with time <= to (binary search). */
export function endIndex(all: readonly Candle[], to?: number): number {
  if (to === undefined) return all.length;
  let lo = 0, hi = all.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid]!.time <= to) lo = mid + 1; else hi = mid; }
  return lo;
}
