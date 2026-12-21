import type { NewsEvent } from "@chartlab/contract";

/** Currencies whose news moves a symbol: both legs of a pair; gold and silver follow USD. */
export function newsCurrencies(symbol: string): string[] {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.length < 6) return ["USD"];
  const legs = [s.slice(0, 3), s.slice(3, 6)].map((c) => (c === "XAU" || c === "XAG" ? "USD" : c));
  return [...new Set(legs)];
}

/**
 * Symbols whose candles are stored in MT5 broker server time (New York + 7 h: UTC+2 in winter, UTC+3 in US summer
 * time) rather than UTC. XAUUSD came from the FTMO MT5 terminal. News is kept in UTC, so for these symbols it is moved
 * onto the candles' clock; otherwise a 13:30 UTC release would sit two or three hours before its spike.
 */
export const BROKER_CLOCK_SYMBOLS: ReadonlySet<string> = new Set(["XAUUSD"]);

/** True while New York is on daylight saving time (second Sunday of March 07:00 UTC to first Sunday of November 06:00 UTC). */
export function usDaylightTime(t: number): boolean {
  const y = new Date(t * 1000).getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const start = Date.UTC(y, 2, nthSunday(2, 2), 7) / 1000;
  const end = Date.UTC(y, 10, nthSunday(10, 1), 6) / 1000;
  return t >= start && t < end;
}

/** A UTC time on the clock the symbol's candles use. */
export function toSymbolClock(symbol: string, t: number): number {
  if (!BROKER_CLOCK_SYMBOLS.has(symbol.toUpperCase())) return t;
  return t + (usDaylightTime(t) ? 3 : 2) * 3600;
}

/** Events for a symbol between from and to (inclusive, on the symbol's candle clock). `all` must be sorted by UTC time. */
export function newsFor(all: readonly NewsEvent[], symbol: string, from: number, to: number): NewsEvent[] {
  const cur = new Set(newsCurrencies(symbol));
  const shifted = BROKER_CLOCK_SYMBOLS.has(symbol.toUpperCase());
  const lead = shifted ? 3 * 3600 : 0; // the clock runs at most 3 h ahead of UTC
  let lo = 0, hi = all.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (all[m]!.time < from - lead) lo = m + 1; else hi = m; }
  const out: NewsEvent[] = [];
  for (let i = lo; i < all.length && all[i]!.time <= to; i++) {
    const e = all[i]!;
    if (!cur.has(e.currency)) continue;
    const t = shifted ? toSymbolClock(symbol, e.time) : e.time;
    if (t >= from && t <= to) out.push(t === e.time ? e : { ...e, time: t });
  }
  return out;
}
