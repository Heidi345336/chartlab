import { defineBot } from "@chartlab/contract";
import { chartSeconds, emaSeries, higherTf, runState, serverWeek } from "./helpers.js";

/**
 * Heidi's 1H trend / 5m pullback. Run on M5.
 * 1. 1H trend: EMA20 above EMA50 = buys only, below = sells only.
 * 2. A finished 1H candle touches the 1H EMA20 and closes on the trend side: the setup is armed.
 * 3. "The move" on 5m (within armBars): moveType 1 = the 5m EMA20 crosses the EMA50 in the trend direction;
 *    moveType 0 = a close past the last 5m swing high/low with the 5m EMAs on the trend side.
 * 4. A limit order sits at the 5m EMA50 (moved every bar) for up to orderBars.
 * 5. Stop: beyond the nearest 5m swing to the left that gives at least minStopAtr x 5m ATR of risk;
 *    if the nearest is too tight, the next one further out; none within lookback = no trade.
 * 6. Target tpR. Only the first trade of each week (oneAWeek 1).
 * Every step is logged (ctx.note) so each setup can be checked on the chart.
 */
interface St {
  lastH4: number; len4: number; f4: Float64Array; s4: Float64Array; touch4At: number; dir4: number; zone4: number;
  last15: number; len15: number; f15: Float64Array; s15: Float64Array;
  lastH1: number; emaLen: number; f1: Float64Array; s1: Float64Array;
  phase: 0 | 1 | 2; dir: number; armedAt: number; placedAt: number; stop: number; noted: boolean;
  highs: { i: number; p: number }[]; lows: { i: number; p: number }[]; tradedWeek: number; away: boolean;
  week: number; wOpen: number; pOpen: number; pClose: number;
}
const state = runState<St>(() => ({
  lastH4: -1, len4: 0, f4: new Float64Array(0), s4: new Float64Array(0), touch4At: -1, dir4: 0, zone4: -1,
  last15: -1, len15: 0, f15: new Float64Array(0), s15: new Float64Array(0),
  lastH1: -1, emaLen: 0, f1: new Float64Array(0), s1: new Float64Array(0),
  phase: 0, dir: 0, armedAt: 0, placedAt: 0, stop: NaN, noted: false, highs: [], lows: [], tradedWeek: -1, away: false,
  week: -1, wOpen: NaN, pOpen: NaN, pClose: NaN,
}));
const f2 = (n: number) => n.toFixed(2);

export const pullback5 = defineBot({
  id: "pullback-5m",
  name: "4H/1H trend, 15m/5m pullback",
  description: "Your 4H + 1H trend, 15m + 5m pullback (rules shown on the chart). 1H candle touches the 1H EMA20 (armClose 1 = must close back past it), the 5m EMA20 crosses the 50 in the trend direction (moveType 0 = 5m break of structure instead), limit at the 5m EMA20 (entryEma 50 for the EMA50) only after a candle clears it by 0.5 ATR; if price runs 2R away without pulling back the move is gone and it waits for a new cross, stop beyond 5m structure (not tighter than 1 ATR), target last week's open/close when it's 1.5R+ away, else 10R (tpLevel 0 = always 10R). oneAWeek 1 = first trade of the week only. Every setup step is listed in Setups and marked on the chart. Run on M5.",
  rules: [
    "Direction: 4H and 1H in line. 4H = price closed past the 4H EMA50 (EMAs need not have crossed). 1H = EMA20 past EMA50.",
    "Zone: the 4H comes back to its EMA20 (or EMA50), and while it is there the 1H, EMAs in line, touches its EMA20.",
    "15m: EMA20 past EMA50 in the trade direction.",
    "5m trigger: EMA20 crosses EMA50 in the trade direction.",
    "Price must move away from the 5m EMA20 first (0.5 ATR), then limit at the 5m EMA20.",
    "If price runs 2R without pulling back, the move is gone - wait for a new 5m cross.",
    "Stop beyond 5m structure, at least 1 ATR. Target last week's open/close if 1.5R+ away, else 10R.",
    "Any timeframe falling out of line cancels the order or drops the setup.",
  ],
  inputs: { fast: 20, slow: 50, pivot: 3, armBars: 144, orderBars: 144, atrPeriod: 14, minStopAtr: 1, stopBufAtr: 0.1, lookback: 150, tpR: 10, oneAWeek: 0, moveType: 1, entryEma: 20, armClose: 0, tpLevel: 1, minLevelR: 1.5, awayAtr: 0.5, goneR: 2, need4h: 0, h4Bars: 3, near4hR: 0, near4hTpR: 0 },
  onBar(ctx) {
    const p = ctx.inputs, cs = ctx.candles, i = ctx.index, bar = ctx.bar;
    const sec = chartSeconds(cs, i);
    if (sec > 300) return;
    const st = state(cs, i);
    const wk = serverWeek(bar.time);
    if (wk !== st.week) {
      if (st.week !== -1 && i > 0) { st.pOpen = st.wOpen; st.pClose = cs[i - 1]!.close; }
      st.week = wk; st.wOpen = bar.open;
    }

    // Confirm 5m fractal swings (pivot bars each side).
    const P = p.pivot, k = i - P;
    if (k - P >= 0) {
      let isH = true, isL = true;
      for (let q = k - P; q <= k + P; q++) { if (cs[q]!.high > cs[k]!.high) isH = false; if (cs[q]!.low < cs[k]!.low) isL = false; }
      if (isH) st.highs.push({ i: k, p: cs[k]!.high });
      if (isL) st.lows.push({ i: k, p: cs[k]!.low });
      if (st.highs.length > 400) st.highs.splice(0, 200);
      if (st.lows.length > 400) st.lows.splice(0, 200);
    }

    // 4H touches of the 4H EMA20 / EMA50 (always marked; need4h 1 = only arm within h4Bars 4H candles after one).
    const h4 = higherTf(cs, 14400, sec);
    const n4 = h4.closedBy[i]!;
    if (n4 !== st.lastH4) {
      st.lastH4 = n4;
      if (st.len4 !== h4.bars.length) { st.f4 = emaSeries(h4.bars, p.fast); st.s4 = emaSeries(h4.bars, p.slow); st.len4 = h4.bars.length; }
      const q = n4 - 1, b4 = h4.bars[q], a4 = st.f4[q], c4 = st.s4[q];
      if (b4 && a4 !== undefined && c4 !== undefined && Number.isFinite(a4) && Number.isFinite(c4)) {
        const t20 = b4.low <= a4 && b4.high >= a4, t50 = b4.low <= c4 && b4.high >= c4;
        st.dir4 = b4.close > c4 ? 1 : b4.close < c4 ? -1 : 0;
        // In the zone = the 4H candle reached its EMA20 or EMA50 and closed on the trend side of the EMA50.
        if ((t20 || t50) && st.dir4) st.zone4 = n4;
        if (t20 || t50) {
          st.touch4At = n4;
          ctx.note(`4H touched ${t20 && t50 ? `EMA${p.fast} and EMA${p.slow}` : t20 ? `EMA${p.fast}` : `EMA${p.slow}`}`, "setup", t20 ? a4 : c4);
        }
      }
    }

    if (ctx.position) {
      if (st.phase !== 0) { st.tradedWeek = serverWeek(ctx.position.entryTime); st.phase = 0; }
      return;
    }
    const reset = (why: string) => { if (ctx.pendingOrders) ctx.cancelPending(); ctx.note(why, "skip"); st.phase = 0; };
    if (p.oneAWeek && st.tradedWeek === wk) { if (st.phase) reset("Already traded this week"); return; }

    // 1H trend and touch of the 1H EMA20, on each finished 1H candle.
    const h1 = higherTf(cs, 3600, sec);
    const n1 = h1.closedBy[i]!;
    if (n1 !== st.lastH1) {
      st.lastH1 = n1;
      if (st.emaLen !== h1.bars.length) { st.f1 = emaSeries(h1.bars, p.fast); st.s1 = emaSeries(h1.bars, p.slow); st.emaLen = h1.bars.length; }
      const h = n1 - 1, f = st.f1[h], s = st.s1[h], c = h1.bars[h];
      if (c && f !== undefined && s !== undefined && Number.isFinite(f) && Number.isFinite(s)) {
        const trend = f > s ? 1 : f < s ? -1 : 0;
        if (st.phase && trend !== st.dir) { reset("1H trend flipped - setup dropped"); }
        if (st.phase && st.dir4 !== st.dir) { reset("4H no longer in line (price back across the 4H EMA50) - setup dropped"); }
        // Arm only when the 4H has come back to its EMA20/50 zone (within h4Bars 4H candles) and the 1H, in line, touches its EMA20.
        const zoneOk = st.zone4 >= 0 && n4 - st.zone4 <= p.h4Bars;
        if (st.phase === 0 && trend && trend === st.dir4 && zoneOk) {
          // armClose 1: close back on the trend side of the EMA20. armClose 0: a touch is enough, as long as it closes on the trend side of the EMA50.
          const touch = p.armClose
            ? (trend === 1 ? c.low <= f && c.close > f : c.high >= f && c.close < f)
            : (trend === 1 ? c.low <= f && c.close > s : c.high >= f && c.close < s);
          if (touch && p.need4h && (st.touch4At < 0 || n4 - st.touch4At > p.h4Bars)) { /* no recent 4H touch */ }
          else if (touch) {
            st.phase = 1; st.dir = trend; st.armedAt = i;
            ctx.note(`4H at its EMA zone + 1H touched EMA${p.fast} - looking for 15m + 5m ${trend === 1 ? "buy" : "sell"}`, "setup", f);
          }
        }
      }
    }
    if (st.phase === 0) return;

    const e20 = ctx.ema(p.fast), e50 = ctx.ema(p.slow), atr = ctx.atr(p.atrPeriod);
    if (e20 === null || e50 === null || atr === null || atr <= 0) return;
    const d = st.dir;
    // 15m EMAs must point the trade's way for the 5m trigger and while the order is live.
    const m15 = higherTf(cs, 900, sec), n15 = m15.closedBy[i]!;
    if (st.len15 !== m15.bars.length) { st.f15 = emaSeries(m15.bars, p.fast); st.s15 = emaSeries(m15.bars, p.slow); st.len15 = m15.bars.length; }
    const a15 = st.f15[n15 - 1], b15 = st.s15[n15 - 1];
    const ok15 = a15 !== undefined && b15 !== undefined && (d === 1 ? a15 > b15 : a15 < b15);

    if (st.phase === 1) {
      if (i - st.armedAt > p.armBars) { reset("No 5m move in time - setup dropped"); return; }
      if (p.moveType === 1) {
        // The move = the 5m EMA20 crossing the EMA50 in the trend direction.
        const a1 = ctx.ema(p.fast, 1), b1 = ctx.ema(p.slow, 1);
        if (a1 === null || b1 === null) return;
        const crossed = d === 1 ? e20 > e50 && a1 <= b1 : e20 < e50 && a1 >= b1;
        if (!crossed || !ok15) return;
        st.phase = 2; st.placedAt = i; st.noted = false; st.stop = NaN; st.away = false;
        ctx.note(`5m move: EMA${p.fast} crossed ${d === 1 ? "above" : "below"} EMA${p.slow} - waiting for EMA${p.entryEma}`, "setup", e50);
      } else {
        const sw = d === 1 ? st.highs[st.highs.length - 1] : st.lows[st.lows.length - 1];
        const prev = cs[i - 1]!;
        if (!sw || sw.i < st.armedAt - p.lookback) return;
        const broke = d === 1 ? bar.close > sw.p && prev.close <= sw.p : bar.close < sw.p && prev.close >= sw.p;
        if (!broke || (d === 1 ? e20 <= e50 : e20 >= e50)) return;
        st.phase = 2; st.placedAt = i; st.noted = false; st.stop = NaN; st.away = false;
        ctx.note(`5m move: broke swing ${d === 1 ? "high" : "low"} ${f2(sw.p)} - waiting for EMA${p.entryEma}`, "setup", sw.p);
      }
    }

    // phase 2: limit at the 5m EMA50, stop beyond structure.
    if (i - st.placedAt > p.orderBars) { reset("Limit not filled in time - setup dropped"); return; }
    if (!Number.isNaN(st.stop) && (d === 1 ? bar.close < st.stop : bar.close > st.stop)) { reset(`Closed past the stop ${f2(st.stop)} before filling - dropped`); return; }
    const price = p.entryEma === p.fast ? e20 : e50;
    // Both EMAs must point the trade's way whenever the order is live (1H is checked on every 1H close above).
    if ((d === 1 ? e20 <= e50 : e20 >= e50) || !ok15) { if (ctx.pendingOrders) ctx.cancelPending(); return; }
    // No order until a whole 5m candle has cleared the entry EMA by awayAtr x ATR: the pullback must come after the move, not during the cross.
    if (!st.away) {
      const clear = d === 1 ? bar.low - price >= p.awayAtr * atr : price - bar.high >= p.awayAtr * atr;
      if (!clear) return;
      st.away = true;
      ctx.note(`Price moved away from EMA${p.entryEma} - limit now live`, "setup", price);
    }
    // Move gone: price ran goneR x risk away from the entry EMA without pulling back. Drop it and wait for a brand-new 5m cross.
    if (!Number.isNaN(st.stop) && (d === 1 ? bar.close - price : price - bar.close) >= p.goneR * Math.abs(price - st.stop)) {
      if (ctx.pendingOrders) ctx.cancelPending();
      ctx.note(`Move ran ${p.goneR}R+ without a pullback - waiting for a new 5m cross`, "skip");
      st.phase = 1; return;
    }
    if (d === 1 ? price >= bar.close : price <= bar.close) return; // price already through the EMA: wait
    const buf = p.stopBufAtr * atr, minRisk = p.minStopAtr * atr;
    const pool = d === 1 ? st.lows : st.highs;
    let stop = NaN;
    for (let q = pool.length - 1; q >= 0; q--) {
      const s = pool[q]!;
      if (s.i < i - p.lookback) break;
      const lvl = d === 1 ? s.p - buf : s.p + buf;
      const risk = d === 1 ? price - lvl : lvl - price;
      if (risk >= minRisk) { stop = lvl; break; }
    }
    if (Number.isNaN(stop)) { if (!st.noted) { ctx.note(`No structure stop at least ${f2(minRisk)} away - waiting`, "skip"); st.noted = true; } return; }
    // near4hR > 0: skip when the 4H EMA20 sits just behind the entry (on the stop side, within near4hR x risk) and hasn't been reached yet: a deeper pullback to it is likely.
    let near = false;
    if (p.near4hR > 0) {
      const e4 = st.f4[n4 - 1];
      const behind = e4 !== undefined && Number.isFinite(e4) ? (d === 1 ? price - e4 : e4 - price) : NaN;
      if (behind > 0 && behind <= p.near4hR * Math.abs(price - stop)) {
        // near4hTpR > 0: take it with a small target instead of skipping.
        if (p.near4hTpR > 0) near = true;
        else { reset(`4H EMA${p.fast} ${f2(e4!)} just ${d === 1 ? "below" : "above"} - deeper pullback likely, skipped`); return; }
      }
    }
    const first = Number.isNaN(st.stop);
    st.stop = stop;
    if (ctx.pendingOrders) ctx.cancelPending();
    // tpLevel 1: target last week's open or close if one lies ahead at least minLevelR away (else tpR).
    const risk = Math.abs(price - stop);
    let lvl = NaN;
    if (p.tpLevel) for (const L of [st.pOpen, st.pClose]) {
      if (!Number.isFinite(L)) continue;
      const dist = d === 1 ? L - price : price - L;
      if (dist >= p.minLevelR * risk && (Number.isNaN(lvl) || Math.abs(L - price) < Math.abs(lvl - price))) lvl = L;
    }
    if (near) lvl = NaN;
    const tgt = near ? { tpR: p.near4hTpR } : Number.isNaN(lvl) ? { tpR: p.tpR } : { tp: lvl };
    const order = { type: "limit" as const, price, sl: stop, ...tgt, expiryBars: 1, tag: d === 1 ? "Pullback buy" : "Pullback sell" };
    if (d === 1) ctx.buy(order); else ctx.sell(order);
    if (first) { ctx.note(`Limit ${d === 1 ? "buy" : "sell"} at EMA${p.entryEma} ${f2(price)}, SL ${f2(stop)} (risk ${f2(risk)}), ${near ? `${p.near4hTpR}R (4H EMA${p.fast} close behind)` : Number.isNaN(lvl) ? `${p.tpR}R` : `TP last week's level ${f2(lvl)} (${f2(Math.abs(lvl - price) / risk)}R)`}`, "order", price); }
  },
});
