import { defineBot } from "@chartlab/contract";
import { GLD_LAST_DAY, GLD_REGIME } from "./gldRegime.js";
import { atrSeries, chartSeconds, emaSeries, higherTf, runState } from "./helpers.js";

/** GLD holdings trend for the last day before `t`'s UTC day: +1 rising, -1 falling, 0 unknown. */
function gldDir(t: number): number {
  const day0 = t - (t % 86400);
  if (day0 - 86400 > GLD_LAST_DAY) return 0;
  let lo = 0, hi = GLD_REGIME.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (GLD_REGIME[mid]![0] < day0) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans < 0 ? 0 : GLD_REGIME[ans]![1];
}

/**
 * TightBox (port of TightBoxEA v1.00). Checked on each finished H1 candle; run it on H1 or lower.
 * BUY: H1 EMA50 above EMA200, GLD holdings up over 20 days, the last 8 H1 candles span less than 0.75 x H4 ATR(14),
 * and the candle dipped to EMA50 and closed back above. SELL mirrors. Stop 0.5 x H4 ATR, target 10R, max 60 days.
 * Differences from the EA: one trade at a time (the EA allows one buy and one sell together), and no "2 losses a week" pause.
 */
export const tightBox = defineBot({
  id: "tight-box",
  name: "TightBox 10R",
  description: "Your TightBox EA: quiet market (8 H1 candles inside 0.75 H4 ATR), H1 trend EMA50/200, dip to EMA50 and close back, GLD gold-ETF holdings in the same direction. Stop 0.5 H4 ATR, target 10R, max 60 days. Gold only; run on H1 or lower. GLD data ends 2026-11-16 (set useGld 0 to trade after).",
  inputs: { fastEma: 50, slowEma: 200, boxCandles: 8, boxMaxAtr: 0.75, atrPeriod: 14, stopAtr: 0.5, tpR: 10, maxHoldDays: 60, useGld: 1, buys: 1, sells: 1 },
  onBar(ctx) {
    const p = ctx.inputs, cs = ctx.candles, i = ctx.index;
    const sec = chartSeconds(cs, i);
    if (sec > 3600) return;
    const h1 = higherTf(cs, 3600, sec), h4 = higherTf(cs, 14400, sec);
    const st = state(cs, i);

    if (ctx.position && ctx.bar.time + sec - ctx.position.entryTime >= p.maxHoldDays * 86400) { ctx.close(); return; }
    const n1 = h1.closedBy[i]!;
    if (n1 === st.lastH1) return;          // no new finished H1 candle on this bar
    st.lastH1 = n1;
    if (ctx.position) return;
    const k = n1 - 1;
    if (k < Math.max(p.slowEma, p.boxCandles)) return;

    if (!st.ema || st.ema.length !== h1.bars.length) {
      st.ema = { fast: emaSeries(h1.bars, p.fastEma), slow: emaSeries(h1.bars, p.slowEma), length: h1.bars.length };
      st.atr4 = atrSeries(h4.bars, p.atrPeriod);
    }
    const f = st.ema.fast[k]!, s = st.ema.slow[k]!;
    const n4 = h4.closedBy[i]!;
    const atr = st.atr4![n4 - 1];
    if (!Number.isFinite(f) || !Number.isFinite(s) || atr === undefined || !Number.isFinite(atr) || atr <= 0) return;

    let hi = -Infinity, lo = Infinity;
    for (let b = k - p.boxCandles + 1; b <= k; b++) { hi = Math.max(hi, h1.bars[b]!.high); lo = Math.min(lo, h1.bars[b]!.low); }
    if (hi - lo >= p.boxMaxAtr * atr) return;

    const c = h1.bars[k]!;
    let side = 0;
    if (f > s && c.low <= f && c.close > f) side = 1;
    if (f < s && c.high >= f && c.close < f) side = -1;
    if (!side || (side === 1 && !p.buys) || (side === -1 && !p.sells)) return;
    if (p.useGld && gldDir(h4.bars[n4 - 1]!.time - 3 * 3600) !== side) return;

    const order = { slDistance: p.stopAtr * atr, tpR: p.tpR, tag: side === 1 ? "TightBox buy" : "TightBox sell" };
    if (side === 1) ctx.buy(order); else ctx.sell(order);
  },
});

const state = runState(() => ({ lastH1: -1, ema: null as null | { fast: Float64Array; slow: Float64Array; length: number }, atr4: null as Float64Array | null }));
