import { defineBot } from "@chartlab/contract";
import { runState, serverClock } from "./helpers.js";

/**
 * Heidi1st (port of Heidi1stEA_AutoExec v2.10, trend mode; the tunnel mode is off in the live EA too).
 * Runs on the chart's timeframe (the EA trades M5).
 * Trend = EMA20/50/100 stacked in order on every one of the last 12 bars.
 * Arm when a bar closes inside the EMA50-EMA100 zone; track the pullback's extreme while armed;
 * cancel if a bar closes past EMA100. Enter when a bar closes back past EMA50 in the trend direction
 * with a body of at least 0.5 ATR. Stop = pullback extreme -/+ 2 ATR, target 1R. Server-time session 08-16.
 */
export const heidi1st = defineBot({
  id: "heidi1st",
  name: "Heidi1st",
  description: "Your Heidi1st EA, trend mode: EMA20/50/100 stacked for 12 bars, arm on a pullback into the EMA50-100 zone, enter on a strong candle back past EMA50. Stop past the pullback by 2 ATR, target 1R, London session (08-16 server time). Made for M5.",
  inputs: { fast: 20, mid: 50, slow: 100, regimeBars: 12, zone: 2, bodyAtr: 0.5, atrPeriod: 14, stopAtr: 2, tpR: 1, sessionStart: 8, sessionEnd: 16 },
  onBar(ctx) {
    const p = ctx.inputs;
    const st = state(ctx.candles, ctx.index);
    if (ctx.position) return;
    const { hour } = serverClock(ctx.bar.time);
    const inSession = p.sessionStart <= p.sessionEnd ? hour >= p.sessionStart && hour < p.sessionEnd : hour >= p.sessionStart || hour < p.sessionEnd;
    if (!inSession) { st.bull = st.bear = false; return; }

    // Regime: all three EMAs in order on each of the last regimeBars bars.
    let allBull = true, allBear = true;
    for (let b = 0; b < p.regimeBars; b++) {
      const f = ctx.ema(p.fast, b), m = ctx.ema(p.mid, b), s = ctx.ema(p.slow, b);
      if (f === null || m === null || s === null) return;
      if (!(f > m && m > s)) allBull = false;
      if (!(f < m && m < s)) allBear = false;
    }
    if (!allBull && !allBear) { st.bull = st.bear = false; return; }

    const ef = ctx.ema(p.fast)!, em = ctx.ema(p.mid)!, es = ctx.ema(p.slow)!, atr = ctx.atr(p.atrPeriod);
    if (atr === null || atr <= 0) return;
    const near = p.zone === 1 ? ef : em, far = p.zone === 1 ? em : es;
    const { open, high, low, close } = ctx.bar;
    const strong = p.bodyAtr <= 0 || Math.abs(close - open) >= p.bodyAtr * atr;

    if (allBull) {
      st.bear = false;
      if (st.bull && close > near && close > open && strong) {
        ctx.buy({ sl: st.extreme - p.stopAtr * atr, tpR: p.tpR, tag: "Heidi1st buy" });
        st.bull = false;
      } else if (close > far && close < near) {
        st.extreme = st.bull ? Math.min(st.extreme, low) : low;
        st.bull = true;
      } else if (st.bull && close < far) st.bull = false;
    } else {
      st.bull = false;
      if (st.bear && close < near && close < open && strong) {
        ctx.sell({ sl: st.extreme + p.stopAtr * atr, tpR: p.tpR, tag: "Heidi1st sell" });
        st.bear = false;
      } else if (close < far && close > near) {
        st.extreme = st.bear ? Math.max(st.extreme, high) : high;
        st.bear = true;
      } else if (st.bear && close > far) st.bear = false;
    }
  },
});

const state = runState(() => ({ bull: false, bear: false, extreme: 0 }));
