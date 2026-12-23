import { defineBot } from "@chartlab/contract";
import { atrSeries, chartSeconds, emaSeries, higherTf, runState, serverWeek } from "./helpers.js";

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
  lastH4: number; cross4At: number; cross4Dir: number; t50At: number; xKind: boolean; by4: boolean; armed4: number; len4: number; f4: Float64Array; s4: Float64Array; t4: Float64Array; gap4: number; touch4At: number; dir4: number; zone4: number;
  last15: number; len15: number; f15: Float64Array; s15: Float64Array;
  lastH1: number; emaLen: number; f1: Float64Array; s1: Float64Array; t1: Float64Array;
  phase: 0 | 1 | 2; dir: number; kind: 1 | 4; ema1: number; armedAt: number; placedAt: number; stop: number; noted: boolean;
  highs: { i: number; p: number }[]; lows: { i: number; p: number }[]; tradedWeek: number; away: boolean;
  posAt: number; risk0: number; be: boolean;
  week: number; wOpen: number; pOpen: number; pClose: number; boxLo: number; boxHi: number;
}
const state = runState<St>(() => ({
  lastH4: -1, cross4At: -1, cross4Dir: 0, t50At: -1, xKind: false, by4: false, armed4: -1, len4: 0, f4: new Float64Array(0), s4: new Float64Array(0), t4: new Float64Array(0), gap4: NaN, touch4At: -1, dir4: 0, zone4: -1,
  last15: -1, len15: 0, f15: new Float64Array(0), s15: new Float64Array(0),
  lastH1: -1, emaLen: 0, f1: new Float64Array(0), s1: new Float64Array(0), t1: new Float64Array(0),
  phase: 0, dir: 0, kind: 4, ema1: 20, armedAt: 0, placedAt: 0, stop: NaN, noted: false, highs: [], lows: [], tradedWeek: -1, away: false,
  posAt: -1, risk0: NaN, be: false,
  week: -1, wOpen: NaN, pOpen: NaN, pClose: NaN, boxLo: NaN, boxHi: NaN,
}));
const f2 = (n: number) => n.toFixed(2);

export const pullback5 = defineBot({
  id: "pullback-5m",
  name: "ICY revised",
  description: "Your 4H + 1H trend, 15m + 5m pullback (rules shown on the chart). Two setups (setups 2 = both, 0 = 4H only, 1 = 1H only): the 4H setup (4H back at its EMA20/50 and in line) aims big; the 1H setup (4H not needed) aims for aTpR (10R), moves the stop to break-even at beR (2R), then exits on a 15m close back across the 15m EMA20 (trail 3). use15 0 turns the 15m rule off. 1H candle touches the 1H EMA20 (armClose 1 = must close back past it), the 5m EMA20 crosses the 50 in the trend direction (moveType 0 = 5m break of structure instead), limit at the 5m EMA20 (entryEma 50 for the EMA50) only after a candle clears it by 0.5 ATR; if price runs 2R away without pulling back the move is gone and it waits for a new cross, stop beyond 5m structure (not tighter than 1 ATR), target last week's open/close when it's 1.5R+ away, else 10R (tpLevel 0 = always 10R). oneAWeek 1 = first trade of the week only. Every setup step is listed in Setups and marked on the chart. Run on M5.",
  rules: [
    "1H direction: EMA20 past EMA50. A 1H candle touches its EMA20 (or EMA50) and closes on the trend side of the EMA50.",
    "4H setup: the 4H has come back to its EMA20 (or EMA50) and closed on the trend side of its EMA50. Big target (below).",
    "1H setup: the 4H does not need to be in line. Target 10R; at 2R the stop goes to break-even, then exit on a 15m close back across the 15m EMA20.",
    "15m: EMA20 past EMA50 in the trade direction.",
    "5m trigger: price closes across the 5m EMA50 in the trade direction (the EMA20 need not have crossed the 50 yet).",
    "Price must move away from the 5m EMA50 first (a whole candle 0.5 ATR away), then a limit at the 5m EMA50 - only the first retest counts.",
    "If price runs 2R without pulling back, the move is gone and the setup is finished - wait for a new 1H touch.",
    "Stop beyond the previous 5m swing low (buy) or high (sell) - not the current one - at least 1 ATR and at most 4 ATR away, set once when the order is placed. 4H setup target: last week's open/close if 1.5R+ away, else 10R.",
    "Sideways market: no rule yet (to be designed on the 1H - evenings are mostly where the chop is).",
    "No new trades on a Friday, and any open trade is closed Friday 21:00 (no weekend holds).",
    "Any timeframe falling out of line cancels the order or drops the setup.",
  ],
  inputs: { fast: 20, slow: 50, pivot: 3, armBars: 144, orderBars: 144, atrPeriod: 14, minStopAtr: 1, stopBufAtr: 0.1, lookback: 150, tpR: 10, oneAWeek: 0, moveType: 2, entryEma: 20, armClose: 0, tpLevel: 1, minLevelR: 1.5, awayAtr: 0.5, goneR: 2, need4h: 0, h4Bars: 3, near4hR: 0, near4hTpR: 0, setups: 2, aTpR: 10, use15: 1, side1h: 0, side4h: 0, noFriday: 1, friCloseHour: 21, stopMode: 0, boxBars: 24, stopSkip: 1, sideOr1h: 1, bigAligned: 0, recross: 0, sideBig: 1, skip50: 0, goneReset: 1, stopLock: 1, maxStopAtr: 4, firstTouch: 1, awayMode: 0, cross4Bars: 0, h4Arm: 0, beR: 2, beLock: 0, trail: 3, exitAll: 0, scanOnly: 0 },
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
      if (st.len4 !== h4.bars.length) { st.f4 = emaSeries(h4.bars, p.fast); st.s4 = emaSeries(h4.bars, p.slow); st.t4 = atrSeries(h4.bars, p.atrPeriod); st.len4 = h4.bars.length; }
      const q = n4 - 1, b4 = h4.bars[q], a4 = st.f4[q], c4 = st.s4[q];
      // How far apart the 4H EMAs are, in 4H ATRs: small = sideways.
      st.gap4 = a4 !== undefined && c4 !== undefined ? Math.abs(a4 - c4) / (st.t4[q] ?? NaN) : NaN;
      if (b4 && a4 !== undefined && c4 !== undefined && Number.isFinite(a4) && Number.isFinite(c4)) {
        const t20 = b4.low <= a4 && b4.high >= a4, t50 = b4.low <= c4 && b4.high >= c4;
        st.dir4 = b4.close > c4 ? 1 : b4.close < c4 ? -1 : 0;
        // In the zone = the 4H candle reached its EMA20 or EMA50 and closed on the trend side of the EMA50.
        if ((t20 || t50) && st.dir4) st.zone4 = n4;
        if (t50) st.t50At = n4;
        // When did the 4H EMA20 last cross the EMA50, and which way.
        const pa = st.f4[q - 1], pc = st.s4[q - 1];
        if (pa !== undefined && pc !== undefined && Math.sign(a4 - c4) !== Math.sign(pa - pc) && a4 !== c4) { st.cross4At = n4; st.cross4Dir = a4 > c4 ? 1 : -1; }
        if (t20 || t50) {
          st.touch4At = n4;
          ctx.note(`4H touched ${t20 && t50 ? `EMA${p.fast} and EMA${p.slow}` : t20 ? `EMA${p.fast}` : `EMA${p.slow}`}`, "setup", t20 ? a4 : c4);
        }
      }
    }

    // Candle-clock day and hour (XAUUSD candles are in broker server time).
    const when = new Date(bar.time * 1000), dow = when.getUTCDay(), hour = when.getUTCHours();
    if (ctx.position && p.friCloseHour > 0 && dow === 5 && hour >= p.friCloseHour) { ctx.close(); ctx.note("Friday evening - position closed before the weekend", "skip"); }
    const pos = ctx.position;
    // scanOnly 1 (teach mode's setup finder): close every trade at once, so setups that form while a real trade
    // would still be open are found too. Results of this run mean nothing; only the entries are used.
    if (pos && p.scanOnly) { ctx.close(); st.phase = 0; return; }
    if (pos) {
      if (st.phase !== 0) { st.tradedWeek = serverWeek(pos.entryTime); st.phase = 0; }
      if (st.posAt !== pos.entryTime) { st.posAt = pos.entryTime; st.risk0 = Math.abs(pos.entryPrice - pos.sl); st.be = false; }
      // Trade management for 1H-setup trades (exitAll 1 = every trade).
      if (!(p.exitAll || (pos.tag ?? "").startsWith("1H"))) return;
      const L = pos.side === "long", sg = L ? 1 : -1, r0 = st.risk0;
      // beR > 0: once price has gone beR x risk our way, the stop goes to entry (+ beLock x risk).
      if (p.beR > 0 && !st.be && (L ? bar.high - pos.entryPrice : pos.entryPrice - bar.low) >= p.beR * r0) {
        st.be = true; ctx.moveStop(pos.entryPrice + sg * p.beLock * r0);
        ctx.note(`${p.beR}R reached - stop to ${p.beLock ? `+${p.beLock}R` : "break-even"}`, "order", pos.entryPrice);
      }
      if (p.trail === 0 || (p.beR > 0 && !st.be)) return;
      if (p.trail === 1) {
        // Trail behind each new 5m swing low (buy) / high (sell) that formed after the entry.
        const s = (L ? st.lows : st.highs).at(-1), a5 = ctx.atr(p.atrPeriod) ?? 0;
        if (s && cs[s.i]!.time > pos.entryTime) {
          const lvl = s.p - sg * p.stopBufAtr * a5;
          if (L ? lvl > pos.sl : lvl < pos.sl) ctx.moveStop(lvl);
        }
      } else if (p.trail === 2) {
        // Exit on a 5m close back across the EMA50.
        const e = ctx.ema(p.slow);
        if (e !== null && (L ? bar.close < e : bar.close > e)) { ctx.close(); ctx.note("5m closed back across EMA50 - exit", "order"); }
      } else if (p.trail === 3) {
        // Exit on a 15m close back across the 15m EMA20.
        const m = higherTf(cs, 900, sec), n = m.closedBy[i]!;
        if (st.len15 !== m.bars.length) { st.f15 = emaSeries(m.bars, p.fast); st.s15 = emaSeries(m.bars, p.slow); st.len15 = m.bars.length; }
        const e = st.f15[n - 1], b = m.bars[n - 1];
        if (e !== undefined && b && b.time + 900 <= bar.time + sec && (L ? b.close < e : b.close > e)) { ctx.close(); ctx.note("15m closed back across EMA20 - exit", "order"); }
      }
      return;
    }
    const reset = (why: string) => { if (ctx.pendingOrders) ctx.cancelPending(); ctx.note(why, "skip"); st.phase = 0; };
    if (p.oneAWeek && st.tradedWeek === wk) { if (st.phase) reset("Already traded this week"); return; }
    // noFriday 1: no new trades on a Friday.
    if (p.noFriday && dow === 5) { if (st.phase) reset("Friday - no new trades"); return; }
    // An order placed late on Thursday could fill at Friday's open: no new orders from Thursday 23:00, and waiting ones are cancelled.
    const friNext = p.noFriday && dow === 4 && hour >= 23;
    if (friNext && ctx.pendingOrders) ctx.cancelPending();

    // 1H trend and touch of the 1H EMA20, on each finished 1H candle.
    const h1 = higherTf(cs, 3600, sec);
    const n1 = h1.closedBy[i]!;
    if (n1 !== st.lastH1) {
      st.lastH1 = n1;
      if (st.emaLen !== h1.bars.length) { st.f1 = emaSeries(h1.bars, p.fast); st.s1 = emaSeries(h1.bars, p.slow); st.t1 = atrSeries(h1.bars, p.atrPeriod); st.emaLen = h1.bars.length; }
      const h = n1 - 1, f = st.f1[h], s = st.s1[h], c = h1.bars[h];
      if (c && f !== undefined && s !== undefined && Number.isFinite(f) && Number.isFinite(s)) {
        const trend = f > s ? 1 : f < s ? -1 : 0;
        // h4Arm 1: a setup armed by the 4H touch follows the 4H, so a 1H turning against it (normal in a 4H pullback) does not drop it.
        if (st.phase && trend !== st.dir && !st.by4) { reset("1H trend flipped - setup dropped"); }
        const t4 = Math.sign((st.f4[n4 - 1] ?? NaN) - (st.s4[n4 - 1] ?? NaN)) || 0;
        if (st.phase && st.by4 && t4 !== st.dir) { reset("4H trend flipped - setup dropped"); }
        // h4Arm 1: price back at the 4H EMA20/50 and closing on the trend side of the 4H EMA50 arms a 4H setup in the 4H direction,
        // whatever the 1H is doing (once per 4H touch).
        if (p.h4Arm && st.phase === 0 && p.setups !== 1 && t4 && st.dir4 === t4 && st.zone4 >= 0 && n4 - st.zone4 <= p.h4Bars && st.armed4 !== st.zone4) {
          st.armed4 = st.zone4; st.by4 = true; st.xKind = false;
          st.phase = 1; st.dir = t4; st.armedAt = i; st.kind = 4; st.ema1 = st.t50At === st.zone4 ? p.slow : p.fast;
          ctx.note(`4H back at its EMA${st.ema1} with the 4H trend ${t4 === 1 ? "up" : "down"} - looking for ${p.use15 ? "15m + " : ""}5m ${t4 === 1 ? "buy" : "sell"} (1H not needed)`, "setup", st.f4[n4 - 1]);
        }
        if (st.phase && st.kind === 4 && st.dir4 !== st.dir) { reset("4H no longer in line (price back across the 4H EMA50) - setup dropped"); }
        // setups 0 = 4H setup only, 1 = 1H setup only, 2 = both. The 4H setup needs the 4H back at its EMA20/50 zone
        // (within h4Bars 4H candles) and in line; the 1H setup needs only the 1H. Both need the 1H touch.
        if (st.phase === 0 && trend) {
          // armClose 1: close back on the trend side of the EMA20. armClose 0: a touch is enough, as long as it closes on the trend side of the EMA50.
          const touch = p.armClose
            ? (trend === 1 ? c.low <= f && c.close > f : c.high >= f && c.close < f)
            : (trend === 1 ? c.low <= f && c.close > s : c.high >= f && c.close < s);
          const zoneOk = st.zone4 >= 0 && n4 - st.zone4 <= p.h4Bars && trend === st.dir4;
          // Sideways filter: side1h / side4h = the 1H / 4H EMA20 and EMA50 must be at least this many ATRs apart.
          const gap1 = Math.abs(f - s) / (st.t1[h] ?? NaN);
          // sideOr1h > 0: a strong 1H trend (EMAs at least this many 1H ATRs apart) overrides the 4H sideways check.
          const strong1h = p.sideOr1h > 0 && gap1 >= p.sideOr1h;
          const sideways = (p.side1h > 0 && !(gap1 >= p.side1h)) || (p.side4h > 0 && !(st.gap4 >= p.side4h) && !strong1h);
          if (touch && sideways && !(!p.sideBig && p.setups !== 1 && zoneOk)) if (!(p.cross4Bars > 0 && st.cross4Dir === trend && n4 - st.cross4At <= p.cross4Bars)) ctx.note(`Sideways (1H EMAs ${gap1.toFixed(2)} ATR apart, 4H ${st.gap4.toFixed(2)}) - no setup`, "skip", f);
          const recent4h = !p.need4h || (st.touch4At >= 0 && n4 - st.touch4At <= p.h4Bars);
          // sideBig 0: the 4H setup skips the sideways check (its EMAs are always close together when price is back at them).
          // cross4Bars > 0: the 4H came back to its EMA50 within cross4Bars 4H candles of its EMAs crossing this way - a fresh 4H trend,
          // usually a big move: taken even though the 4H EMAs are still close (no sideways check), aiming for tpR.
          const fresh = p.cross4Bars > 0 && p.setups !== 1 && touch && st.cross4Dir === trend && st.cross4At >= 0 && n4 - st.cross4At <= p.cross4Bars
            && st.t50At >= 0 && n4 - st.t50At <= p.h4Bars && st.t50At >= st.cross4At;
          const big = fresh || (touch && (!sideways || !p.sideBig) && p.setups !== 1 && zoneOk && recent4h);
          const oneH = touch && !sideways && !big && p.setups >= 1;
          if (big || oneH) {
            // bigAligned 1: a 1H setup in line with the 4H (price past the 4H EMA50) also aims for the big target.
            st.xKind = fresh; st.by4 = false;
            st.phase = 1; st.dir = trend; st.armedAt = i; st.kind = big || (p.bigAligned && trend === st.dir4) ? 4 : 1;
            // Which 1H EMA the candle reached: the EMA50 (deep pullback) or only the EMA20.
            st.ema1 = (trend === 1 ? c.low <= s : c.high >= s) ? p.slow : p.fast;
            // skip50 1: no trade when the 1H candle went down (up) to its EMA50 - only EMA20 pullbacks.
            if (p.skip50 && st.ema1 === p.slow) { ctx.note(`1H reached its EMA${p.slow} - skipped (skip50)`, "skip", s); st.phase = 0; }
            ctx.note(`${big ? "4H at its EMA zone + " : "1H setup (4H not needed): "}1H touched EMA${st.ema1} - looking for ${p.use15 ? "15m + " : ""}5m ${trend === 1 ? "buy" : "sell"}`, "setup", f);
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
    const ok15 = !p.use15 || (a15 !== undefined && b15 !== undefined && (d === 1 ? a15 > b15 : a15 < b15));

    // The box = the range of the boxBars 5m candles up to the move (stopMode 1 puts the stop beyond it).
    const markBox = () => {
      let lo = Infinity, hi = -Infinity;
      for (let q = Math.max(0, i - p.boxBars + 1); q <= i; q++) { lo = Math.min(lo, cs[q]!.low); hi = Math.max(hi, cs[q]!.high); }
      st.boxLo = lo; st.boxHi = hi;
    };
    if (st.phase === 1) {
      if (i - st.armedAt > p.armBars) { reset("No 5m move in time - setup dropped"); return; }
      if (p.moveType === 1) {
        // The move = the 5m EMA20 crossing the EMA50 in the trend direction.
        const a1 = ctx.ema(p.fast, 1), b1 = ctx.ema(p.slow, 1);
        if (a1 === null || b1 === null) return;
        const crossed = d === 1 ? e20 > e50 && a1 <= b1 : e20 < e50 && a1 >= b1;
        if (!crossed || !ok15) return;
        st.phase = 2; st.placedAt = i; st.noted = false; st.stop = NaN; st.away = false; markBox();
        ctx.note(`5m move: EMA${p.fast} crossed ${d === 1 ? "above" : "below"} EMA${p.slow} - waiting for EMA${p.entryEma}`, "setup", e50);
      } else if (p.moveType === 2) {
        // The move = a 5m close crossing the EMA50 in the trend direction; the EMAs need not have crossed yet.
        const s1 = ctx.ema(p.slow, 1), prev = cs[i - 1]!;
        if (s1 === null) return;
        const crossed = d === 1 ? bar.close > e50 && prev.close <= s1 : bar.close < e50 && prev.close >= s1;
        if (!crossed || !ok15) return;
        st.phase = 2; st.placedAt = i; st.noted = false; st.stop = NaN; st.away = false; markBox();
        ctx.note(`5m move: price closed ${d === 1 ? "above" : "below"} EMA${p.slow} - waiting for the retest`, "setup", e50);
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
    // recross 1: a 5m close back across the EMA50 (against the trade) before the limit fills voids the cross - wait for a new one.
    if (p.recross && st.placedAt !== i && (d === 1 ? bar.close < e50 : bar.close > e50)) {
      if (ctx.pendingOrders) ctx.cancelPending();
      ctx.note(`5m closed back ${d === 1 ? "below" : "above"} EMA${p.slow} - cross void, waiting for a new one`, "skip", e50);
      st.phase = 1; return;
    }
    // firstTouch 1: only the first retest of the EMA50 after the move counts. If it touched and we are not in a trade, the setup is finished.
    if (p.firstTouch && st.away && (d === 1 ? bar.low <= e50 : bar.high >= e50)) { reset("First retest of the 5m EMA50 did not fill - setup finished"); return; }
    // moveType 2 always retests the EMA50.
    const price = p.moveType !== 2 && p.entryEma === p.fast ? e20 : e50;
    const entryName = `EMA${p.moveType !== 2 && p.entryEma === p.fast ? p.fast : p.slow}`;
    // Both EMAs must point the trade's way whenever the order is live (1H is checked on every 1H close above);
    // moveType 2 only needs price to have crossed the EMA50, not the EMAs themselves.
    if ((p.moveType !== 2 && (d === 1 ? e20 <= e50 : e20 >= e50)) || !ok15) { if (ctx.pendingOrders) ctx.cancelPending(); return; }
    // No order until a whole 5m candle has cleared the entry EMA by awayAtr x ATR: the pullback must come after the move, not during the cross.
    if (!st.away) {
      // awayMode 1: any part of the candle (its high for a buy, low for a sell) reached awayAtr x ATR from the EMA - so a fast
      // move away and straight back still gets an order in time for the retest. 0: the whole candle must be clear.
      const clear = p.awayMode
        ? (d === 1 ? bar.high - price >= p.awayAtr * atr : price - bar.low >= p.awayAtr * atr)
        : (d === 1 ? bar.low - price >= p.awayAtr * atr : price - bar.high >= p.awayAtr * atr);
      if (!clear) return;
      st.away = true;
      ctx.note(`Price moved away from ${entryName} - limit now live`, "setup", price);
    }
    // Move gone: price ran goneR x risk away from the entry EMA without pulling back. Drop it and wait for a brand-new 5m cross.
    if (!Number.isNaN(st.stop) && (d === 1 ? bar.close - price : price - bar.close) >= p.goneR * Math.abs(price - st.stop)) {
      if (ctx.pendingOrders) ctx.cancelPending();
      // goneReset 1: the setup is used up - wait for a new 1H touch. 0: keep it and wait for a new 5m cross.
      ctx.note(`Move ran ${p.goneR}R+ without a pullback - ${p.goneReset ? "setup finished, waiting for a new 1H touch" : "waiting for a new 5m cross"}`, "skip");
      st.phase = p.goneReset ? 0 : 1; return;
    }
    if (d === 1 ? price >= bar.close : price <= bar.close) return; // price already through the EMA: wait
    const buf = p.stopBufAtr * atr, minRisk = p.minStopAtr * atr;
    const pool = d === 1 ? st.lows : st.highs;
    let stop = NaN;
    if (p.stopMode === 1 && Number.isFinite(st.boxLo)) {
      const lvl = d === 1 ? st.boxLo - buf : st.boxHi + buf;
      if ((d === 1 ? price - lvl : lvl - price) >= minRisk) stop = lvl;
    }
    // stopSkip 1: skip the latest swing (the current one) and use the previous swing low/high; 0 = the latest.
    if (Number.isNaN(stop)) for (let q = pool.length - 1 - p.stopSkip; q >= 0; q--) {
      const s = pool[q]!;
      if (s.i < i - p.lookback) break;
      const lvl = d === 1 ? s.p - buf : s.p + buf;
      const risk = d === 1 ? price - lvl : lvl - price;
      if (risk >= minRisk) { stop = lvl; break; }
    }
    // stopLock 1: the stop is set once, when the order is first placed, and kept (as long as it is still on the right side).
    if (p.stopLock && !Number.isNaN(st.stop) && (d === 1 ? price - st.stop : st.stop - price) > 0) stop = st.stop;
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
    // maxStopAtr > 0: a stop further than this many 5m ATRs away means no trade.
    if (p.maxStopAtr > 0 && Number.isNaN(st.stop) && Math.abs(price - stop) > p.maxStopAtr * atr) { reset(`Previous swing ${f2(stop)} is ${f2(Math.abs(price - stop) / atr)} ATR away (max ${p.maxStopAtr}) - skipped`); return; }
    const first = Number.isNaN(st.stop);
    st.stop = stop;
    if (ctx.pendingOrders) ctx.cancelPending();
    // tpLevel 1: target last week's open or close if one lies ahead at least minLevelR away (else tpR).
    const risk = Math.abs(price - stop);
    let lvl = NaN;
    const small = st.kind === 1;
    if (p.tpLevel && !small && !st.xKind) for (const L of [st.pOpen, st.pClose]) {
      if (!Number.isFinite(L)) continue;
      const dist = d === 1 ? L - price : price - L;
      if (dist >= p.minLevelR * risk && (Number.isNaN(lvl) || Math.abs(L - price) < Math.abs(lvl - price))) lvl = L;
    }
    if (near) lvl = NaN;
    const tgt = small ? (p.aTpR > 0 ? { tpR: p.aTpR } : {}) : near ? { tpR: p.near4hTpR } : Number.isNaN(lvl) ? { tpR: p.tpR } : { tp: lvl };
    const order = { type: "limit" as const, price, sl: stop, ...tgt, expiryBars: 1, tag: `${small ? "1H" : st.xKind ? "4Hx" : st.by4 ? "4Ht" : "4H"}-${st.ema1} setup ${d === 1 ? "buy" : "sell"}` };
    if (friNext) return;
    if (d === 1) ctx.buy(order); else ctx.sell(order);
    if (first) { ctx.note(`Limit ${d === 1 ? "buy" : "sell"} at ${entryName} ${f2(price)}, SL ${f2(stop)} (risk ${f2(risk)}), ${small ? `${p.aTpR}R (1H setup)` : near ? `${p.near4hTpR}R (4H EMA${p.fast} close behind)` : Number.isNaN(lvl) ? `${p.tpR}R` : `TP last week's level ${f2(lvl)} (${f2(Math.abs(lvl - price) / risk)}R)`}`, "order", price); }
  },
});
