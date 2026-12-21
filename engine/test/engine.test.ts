import { describe, expect, it } from "vitest";
import { defineBot, type Candle, type CostSettings } from "@chartlab/contract";
import { aggregate, cleanCandles, newsCurrencies, newsFor, computeMetrics, ema, rsi, runBacktest, sma } from "../src/index.js";

const noCost: CostSettings = { useBarSpread: false, fixedSpread: 0, commission: 0, slippage: 0 };
const bar = (i: number, o: number, h: number, l: number, c: number, spread = 0): Candle => ({ time: 1_700_000_000 + i * 60, open: o, high: h, low: l, close: c, spread });

/** Bot that buys at market on bar `at` with the given SL/TP. */
const buyAt = (at: number, slDistance: number, tpR: number) => defineBot({
  id: "t", name: "t", description: "", inputs: {},
  onBar(ctx) { if (ctx.index === at) ctx.buy({ slDistance, tpR }); },
});

describe("indicators", () => {
  it("sma", () => { expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]); });
  it("ema seeds with sma", () => {
    const e = ema([1, 2, 3, 4], 3);
    expect(e[2]).toBe(2);
    expect(e[3]).toBeCloseTo(3);
  });
  it("rsi is 100 on a straight rise", () => { expect(rsi([1, 2, 3, 4, 5], 3)[4]).toBe(100); });
});

describe("backtest fills", () => {
  it("market buy fills next open and hits TP for +2R", () => {
    const cs = [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99.5, 100.5), bar(2, 100.5, 103, 100, 102.5)];
    const { trades } = runBacktest(cs, buyAt(0, 1, 2), {}, noCost);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.entryPrice).toBe(100);
    expect(trades[0]!.exitReason).toBe("tp");
    expect(trades[0]!.r).toBeCloseTo(2);
  });
  it("SL and TP in the same bar counts as SL", () => {
    const cs = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 105, 95, 100)];
    const { trades } = runBacktest(cs, buyAt(0, 1, 2), {}, noCost);
    expect(trades[0]!.exitReason).toBe("sl");
    expect(trades[0]!.r).toBeCloseTo(-1);
  });
  it("gap through SL fills at the open (worse than -1R)", () => {
    const cs = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 98, 98, 97, 97)];
    const { trades } = runBacktest(cs, buyAt(0, 1, 2), {}, noCost);
    expect(trades[0]!.exitPrice).toBe(98);
    expect(trades[0]!.r).toBeCloseTo(-2);
  });
  it("spread and commission reduce R", () => {
    const costs: CostSettings = { useBarSpread: false, fixedSpread: 0.1, commission: 0.1, slippage: 0 };
    const cs = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 103, 100, 103)];
    const { trades } = runBacktest(cs, buyAt(0, 1, 2), {}, costs);
    // entry at ask 100.1, sl 99.1, tp 102.1; exit 102.1 -> +2 raw, minus 0.1 commission = 1.9R
    expect(trades[0]!.entryPrice).toBeCloseTo(100.1);
    expect(trades[0]!.r).toBeCloseTo(1.9);
  });
  it("buy stop fills only when price trades through it", () => {
    const bot = defineBot({ id: "s", name: "s", description: "", inputs: {},
      onBar(ctx) { if (ctx.index === 0) ctx.buy({ type: "stop", price: 102, slDistance: 1, tpR: 1 }); } });
    const cs = [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 99.5, 100), bar(2, 101, 102.5, 101.5, 102), bar(3, 102, 104, 102, 103)];
    const { trades } = runBacktest(cs, bot, {}, noCost);
    expect(trades[0]!.entryPrice).toBe(102);
    expect(trades[0]!.entryTime).toBe(cs[2]!.time);
    expect(trades[0]!.exitReason).toBe("tp");
  });
  it("open position is closed at the end", () => {
    const cs = [bar(0, 100, 100, 100, 100), bar(1, 100, 100.5, 99.5, 100.2)];
    const { trades } = runBacktest(cs, buyAt(0, 1, 5), {}, noCost);
    expect(trades[0]!.exitReason).toBe("end");
    expect(trades[0]!.r).toBeCloseTo(0.2);
  });
});

describe("metrics", () => {
  const t = (r: number, year: number) => ({ id: 0, side: "long" as const, entryTime: Date.UTC(year, 0, 2) / 1000, entryPrice: 0, exitTime: 0, exitPrice: 0, sl: 0, tp: null, exitReason: "tp" as const, r, pnl: r, bars: 2 });
  it("computes the core numbers", () => {
    const m = computeMetrics([t(2, 2024), t(-1, 2024), t(-1, 2025), t(-1, 2025), t(3, 2025)], 3600);
    expect(m.trades).toBe(5);
    expect(m.netR).toBe(2);
    expect(m.winRate).toBeCloseTo(0.4);
    expect(m.profitFactor).toBeCloseTo(5 / 3);
    expect(m.maxDrawdownR).toBe(3);
    expect(m.worstLosingStreak).toBe(3);
    expect(m.netRWithoutTop10).toBe(0); // fewer than 10 trades: all removed
    expect(m.avgHoldHours).toBe(2);
    expect(m.byYear.map((y) => y.year)).toEqual([2024, 2025]);
  });
});

describe("aggregate", () => {
  it("weekly bars start Sunday UTC and monthly bars on the 1st", () => {
    const sun = Date.UTC(2024, 0, 7, 22) / 1000, fri = Date.UTC(2024, 0, 12, 20) / 1000, nextSun = Date.UTC(2024, 0, 14, 22) / 1000;
    const m1: Candle[] = [sun, fri, nextSun].map((time, i) => ({ time, open: i, high: i, low: i, close: i, spread: 0 }));
    const w = aggregate(m1, "W1");
    expect(w.map((c) => c.time)).toEqual([Date.UTC(2024, 0, 7) / 1000, Date.UTC(2024, 0, 14) / 1000]);
    const mn = aggregate([...m1, { time: Date.UTC(2024, 1, 2) / 1000, open: 9, high: 9, low: 9, close: 9, spread: 0 }], "MN1");
    expect(mn.map((c) => c.time)).toEqual([Date.UTC(2024, 0, 1) / 1000, Date.UTC(2024, 1, 1) / 1000]);
  });
  it("builds M5 from M1", () => {
    const base = 1_700_000_100; // multiple of 300
    const m1: Candle[] = [0, 1, 2, 3, 4, 5].map((i) => ({ time: base + i * 60, open: i, high: i + 1, low: i - 1, close: i + 0.5, spread: 0.2 }));
    const m5 = aggregate(m1, "M5");
    expect(m5).toHaveLength(2);
    expect(m5[0]).toMatchObject({ open: 0, high: 5, low: -1, close: 4.5 });
  });
});

describe("cleanCandles", () => {
  it("drops impossible bars and isolated spikes, keeps real moves", () => {
    const b = (i: number, p: number) => ({ time: i, open: p, high: p, low: p, close: p, spread: 0 });
    const out = cleanCandles([b(1, 1.1), b(2, 1965), b(3, 1.1), b(4, -0.0001), b(5, 1.1), b(6, 1.5), b(7, 1.5)]);
    expect(out.map((c) => c.time)).toEqual([1, 3, 5, 6, 7]);
  });
});

describe("news", () => {
  it("picks currencies by symbol", () => {
    expect(newsCurrencies("EURUSD")).toEqual(["EUR", "USD"]);
    expect(newsCurrencies("XAUUSD")).toEqual(["USD"]);
  });
  it("filters by time and currency", () => {
    const ev = [10, 20, 30, 40].map((time, i) => ({ time, currency: i % 2 ? "USD" : "JPY", impact: "High", title: String(time) }));
    expect(newsFor(ev, "EURUSD", 15, 40).map((e) => e.time)).toEqual([20, 40]);
  });
  it("moves news onto the broker clock for XAUUSD (NFP lands on the 15:30 spike bar)", () => {
    const summer = Date.UTC(2025, 5, 6, 12, 30) / 1000, winter = Date.UTC(2025, 0, 10, 13, 30) / 1000;
    const ev = [winter, summer].map((time) => ({ time, currency: "USD", impact: "High", title: "Nonfarm Payrolls" }));
    const at = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
    expect(newsFor(ev, "XAUUSD", 0, 2e9).map((e) => at(e.time))).toEqual(["15:30", "15:30"]);
    expect(newsFor(ev, "EURUSD", 0, 2e9).map((e) => at(e.time))).toEqual(["13:30", "12:30"]);
    expect(newsFor(ev, "XAUUSD", winter + 7200, winter + 7200).length).toBe(1);
  });
});

import { openManual, stepManual, closeManual } from "../src/manual.js";
describe("manual replay trading", () => {
  const c = (time: number, o: number, h: number, l: number, cl: number) => ({ time, open: o, high: h, low: l, close: cl, spread: 0 });
  const costs = { spread: 0, commission: 0 };
  it("hits TP at 2R", () => {
    const p = openManual("long", c(0, 100, 100, 100, 100), 0, 1, 2, costs);
    expect(stepManual(p, 1, c(60, 100, 101, 99.5, 100.5), 1, costs)).toBeNull();
    expect(stepManual(p, 1, c(120, 101, 102.5, 100.5, 102), 2, costs)!.r).toBeCloseTo(2);
  });
  it("SL wins when both hit, gaps fill at open", () => {
    const p = openManual("short", c(0, 100, 100, 100, 100), 0, 1, 2, costs);
    expect(stepManual(p, 1, c(60, 100, 101.5, 97, 99), 1, costs)!.exitReason).toBe("sl");
    expect(stepManual(p, 1, c(60, 103, 104, 102, 103), 1, costs)!.r).toBeCloseTo(-3);
    expect(closeManual(p, 1, c(60, 99, 99, 99, 99.5), 1, costs).r).toBeCloseTo(0.5);
  });
});

import { compileBot, BOT_TEMPLATE } from "../src/userBot.js";
describe("user bots", () => {
  it("compiles the TypeScript template", () => {
    const b = compileBot(BOT_TEMPLATE, "u1");
    expect(b.name).toBe("My RSI bot");
    expect(b.inputs.rsiPeriod).toBe(14);
    expect(typeof b.onBar).toBe("function");
  });
  it("explains bad code", () => {
    expect(() => compileBot("defineBot({ name: 'x' })", "u2")).toThrow(/onBar/);
    expect(() => compileBot("this is not code (", "u3")).toThrow(/syntax/);
  });
});

import { candleLevels } from "../src/indicators.js";
describe("candle levels", () => {
  it("prev and current day levels, no look-ahead", () => {
    const H = 3600, D = 86400;
    const bars = [0, 1, 2].flatMap((d) => [0, 1].map((h) => ({ time: d * D + h * H, open: 10 + d, high: 12 + d + h, low: 9 + d - h, close: 11 + d + h, spread: 0 })));
    const [pH, cH] = candleLevels(bars, "D1", ["pH", "cH"]);
    expect(pH!.values).toEqual([null, null, null, null, 14, 14]); // day 0 skipped (may be partial); day 1 high = 14
    expect(cH!.values).toEqual([null, null, 13, 14, 14, 15]);    // current high grows during the day
  });
});

import { PINE_TEMPLATE, pineBot } from "../src/pine.js";
describe("pine strategies", () => {
  const bars = Array.from({ length: 400 }, (_, i) => {
    const c = 100 + 10 * Math.sin(i / 15);
    return { time: i * 3600, open: c - 0.2, high: c + 1, low: c - 1, close: c, spread: 0 };
  });
  const costs = { useBarSpread: false, fixedSpread: 0, commission: 0, slippage: 0 };
  it("runs the template: inputs, crosses, long and short with exits", () => {
    const bot = pineBot(PINE_TEMPLATE, "p1");
    expect(bot.name).toBe("Pine EMA cross");
    expect(bot.inputs).toEqual({ fastLen: 20, slowLen: 50, atrMult: 1.5, rr: 2 });
    const { trades } = runBacktest(bars, bot, bot.inputs, costs);
    expect(trades.length).toBeGreaterThan(3);
    expect(trades.some((t) => t.side === "long")).toBe(true);
    expect(trades.some((t) => t.side === "short")).toBe(true);
    // limit= is an absolute price set at the signal bar; the fill is the next open, so the result is near (not exactly) 2R
    for (const t of trades.filter((t) => t.exitReason === "tp")) expect(t.r).toBeGreaterThan(1.5);
  });
  it("reverses on an opposite entry and explains unsupported code", () => {
    const rev = `//@version=5
strategy("Flip")
len = input.int(10)
m = ta.sma(close, len)
if close > m and close[1] <= m[1]
    strategy.entry("L", strategy.long)
else if close < m and close[1] >= m[1]
    strategy.entry("S", strategy.short)
plot(m)`;
    const bot = pineBot(rev, "p2");
    const { trades } = runBacktest(bars, bot, bot.inputs, costs);
    expect(trades.filter((t) => t.exitReason === "close").length).toBeGreaterThan(0);
    expect(() => pineBot(`strategy("x")\nfor i = 0 to 3\n    x = 1`, "p3")).toThrow(/line 2.*loops/);
    expect(() => pineBot(`strategy("x")\nv = ta.vwap(close)\nif v > 0\n    strategy.entry("L", strategy.long)`, "p4").onBar({} as never)).toThrow();
  });
});
