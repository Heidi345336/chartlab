import type { NewsEvent } from "@chartlab/contract";

/** Currencies whose news moves a symbol: both legs of a pair; gold and silver follow USD. */
export function newsCurrencies(symbol: string): string[] {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.length < 6) return ["USD"];
  const legs = [s.slice(0, 3), s.slice(3, 6)].map((c) => (c === "XAU" || c === "XAG" ? "USD" : c));
  return [...new Set(legs)];
}

/** Events for a symbol between from and to (inclusive). `all` must be sorted by time. */
export function newsFor(all: readonly NewsEvent[], symbol: string, from: number, to: number): NewsEvent[] {
  const cur = new Set(newsCurrencies(symbol));
  let lo = 0, hi = all.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (all[m]!.time < from) lo = m + 1; else hi = m; }
  const out: NewsEvent[] = [];
  for (let i = lo; i < all.length && all[i]!.time <= to; i++) if (cur.has(all[i]!.currency)) out.push(all[i]!);
  return out;
}
