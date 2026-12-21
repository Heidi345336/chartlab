// Command line: run one bot with several input sets and print the usual metrics, overall and per trade tag.
// Nothing is saved. npm run compare -w server -- <SYMBOL> <TF> <botId> '<json array of {label, inputs}>'
import { TIMEFRAME_SECONDS, type CostSettings, type Timeframe, type Trade } from "@chartlab/contract";
import { computeMetrics, runBacktest } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import { writeFileSync } from "node:fs";
import { series } from "../services/marketService.js";

const [symbol = "", tf = "M5", botId = "", json = "[]"] = process.argv.slice(2);
const bot = bots.find((b) => b.id === botId);
if (!bot) { console.error(`Unknown bot ${botId}`); process.exit(1); }
const sets = JSON.parse(json) as { label: string; inputs: Record<string, number>; stopAfter?: number }[];

/** Week number on the candles' clock (weeks start Monday 00:00). */
const weekOf = (t: number) => Math.floor((t / 86400 + 3) / 7);
/** Stop for the rest of the week after `n` stop-outs in a row (a win resets the count). Exact for one-position-at-a-time bots. */
function stopAfterLosses(trades: Trade[], n: number): Trade[] {
  const out: Trade[] = [];
  let wk = -1, run = 0, off = false;
  for (const t of trades) {
    const w = weekOf(t.entryTime);
    if (w !== wk) { wk = w; run = 0; off = false; }
    if (off) continue;
    out.push(t);
    run = t.exitReason === "sl" && t.r < 0 ? run + 1 : 0;
    if (run >= n) off = true;
  }
  return out;
}
const data = series(symbol.toUpperCase(), tf as Timeframe);
const price = data[data.length - 1]?.close ?? 0;
// Same defaults as the app's backtest panel.
const costs: CostSettings = price < 20
  ? { useBarSpread: false, fixedSpread: 0.0001, commission: 0.00007, slippage: 0 }
  : { useBarSpread: true, fixedSpread: 0.3, commission: 0.06, slippage: 0 };

const row = (label: string, trades: Trade[]) => {
  const m = computeMetrics(trades, TIMEFRAME_SECONDS[tf as Timeframe]);
  const yrs = m.byYear.filter((y) => y.trades > 0);
  return {
    label, trades: m.trades, "win%": +(m.winRate * (m.winRate <= 1 ? 100 : 1)).toFixed(1), netR: +m.netR.toFixed(1),
    PF: m.profitFactor === null ? null : +m.profitFactor.toFixed(2), maxDD: +m.maxDrawdownR.toFixed(1), streak: m.worstLosingStreak,
    "R/trade": +m.avgR.toFixed(3), "w/o top10": +m.netRWithoutTop10.toFixed(1), years: `${yrs.filter((y) => y.netR > 0).length}/${yrs.length}`,
    holdH: +m.avgHoldHours.toFixed(1), byYear: yrs.map((y) => `${y.year}:${y.netR.toFixed(0)}`).join(" "),
  };
};

const out: ReturnType<typeof row>[] = [];
for (const s of sets) {
  const res = runBacktest(data, bot, { ...bot.inputs, ...s.inputs }, costs), all = res.trades;
  // LIST_NOTES=1 with LIST_FROM/LIST_TO: also print the bot's setup notes in that window.
  if (process.env.LIST_NOTES && process.env.LIST_FROM && process.env.LIST_TO) {
    const a = Date.parse(`${process.env.LIST_FROM}T00:00:00Z`) / 1000, b = Date.parse(`${process.env.LIST_TO}T23:59:59Z`) / 1000;
    for (const n of res.setups ?? []) if (n.time >= a && n.time <= b) console.error(`NOTE ${new Date(n.time * 1000).toISOString().slice(0, 16)} [${n.kind}] ${n.text}`);
  }
  const trades = s.stopAfter ? stopAfterLosses(all, s.stopAfter) : all;
  // DUMP_FILE with LIST_FROM/LIST_TO: write the candles, trades and setup notes in that window as JSON (for pictures).
  if (process.env.DUMP_FILE && process.env.LIST_FROM && process.env.LIST_TO) {
    const a = Date.parse(`${process.env.LIST_FROM}T00:00:00Z`) / 1000, b = Date.parse(`${process.env.LIST_TO}T23:59:59Z`) / 1000;
    writeFileSync(process.env.DUMP_FILE, JSON.stringify({
      candles: data.filter((c) => c.time >= a - 86400 * 20 && c.time <= b + 86400 * 2).map((c) => [c.time, c.open, c.high, c.low, c.close]),
      trades: trades.filter((t) => t.entryTime >= a && t.entryTime <= b),
      notes: (res.setups ?? []).filter((n) => n.time >= a && n.time <= b),
    }));
  }
  out.push(row(s.label, trades));
  // LIST_FROM / LIST_TO (YYYY-MM-DD): also print each trade in that window to stderr.
  const lf = process.env.LIST_FROM, lt = process.env.LIST_TO;
  if (lf && lt) {
    const a = Date.parse(`${lf}T00:00:00Z`) / 1000, b = Date.parse(`${lt}T23:59:59Z`) / 1000;
    for (const t of trades.filter((x) => x.entryTime >= a && x.entryTime <= b)) {
      console.error(JSON.stringify({ set: s.label, tag: t.tag, entry: new Date(t.entryTime * 1000).toISOString().slice(0, 16), exit: new Date(t.exitTime * 1000).toISOString().slice(0, 16), side: t.side, price: t.entryPrice, sl: t.sl, tp: t.tp, why: t.exitReason, r: +t.r.toFixed(2) }));
    }
  }
  const tags = [...new Set(trades.map((t) => (t.tag ?? "").split(" ")[0] ?? ""))].filter(Boolean);
  if (tags.length > 1) for (const g of tags) out.push(row(`  ${s.label} | ${g} only`, trades.filter((t) => (t.tag ?? "").startsWith(g))));
  console.error(`done ${s.label}`);
}
console.log(JSON.stringify({ symbol, tf, bars: data.length, from: data[0]?.time, to: data[data.length - 1]?.time, costs, rows: out }));
