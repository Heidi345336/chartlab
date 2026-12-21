import { defineBot } from "@chartlab/contract";
import { runState, serverClock, serverWeek } from "./helpers.js";

/**
 * Weekly levels: touch -> break of structure -> retest (port of tester/weekly_levels/weekly_bos.py,
 * with the filtered set: no previous-week open, no Late session (20:00+ server), no Friday, stop under $8).
 * Run on M1 gold. Levels: last week's close and this week's open (server weeks, Monday 00:00 server time).
 * 1. A bar trading within `touch` of a level arms a setup.
 * 2. Within `window` bars, a close past the latest confirmed 3/3 fractal swing sets the direction.
 * 3. Within `retestWindow` bars, price returns to the broken swing (within `retestTol`) and closes back on the
 *    break side: enter next bar. Stop `stopBuf` past the protected swing; cancel if price closes past it.
 * Target 10R; open trades close at the end of the week.
 */
export const weeklyBos = defineBot({
  id: "weekly-bos",
  name: "Weekly levels BOS",
  description: "Your weekly-levels strategy: a touch of last week's close or this week's open, then a 1m break of structure, then the retest. Filtered set (no prev-week open, no Friday, no 20:00+ server time, stop under $8), target 10R, closed at week end. Gold on M1; the $ settings are for gold.",
  inputs: { touch: 1, pivot: 3, window: 120, retestTol: 0.5, retestWindow: 60, stopBuf: 0.5, minStop: 1.5, maxStop: 8, tpR: 10, usePrevOpen: 0, skipFriday: 1, lateHour: 20 },
  onBar(ctx) {
    const p = ctx.inputs, cs = ctx.candles, j = ctx.index, bar = ctx.bar;
    const st = state(cs, j);
    const P = p.pivot;

    // Weekly levels on the server clock.
    const wk = serverWeek(bar.time);
    if (wk !== st.week) {
      if (st.week !== -1) { st.prevOpen = st.weekOpen; st.prevClose = cs[j - 1]!.close; }
      st.week = wk; st.weekOpen = bar.open; st.phase = 0;
    }
    // Close an open trade on the last bar of the week (fills at the next bar).
    const next = cs[j + 1];
    if (ctx.position) {
      if (next && serverWeek(next.time) !== wk) ctx.close();
      st.phase = 0;
      return;
    }

    // Confirm the fractal at j - P once its P right-hand bars exist.
    const k = j - P;
    if (k - P >= 0) {
      let isH = true, isL = true;
      for (let q = k - P; q <= k + P; q++) { if (cs[q]!.high > cs[k]!.high) isH = false; if (cs[q]!.low < cs[k]!.low) isL = false; }
      if (isH) { st.swingHi = cs[k]!.high; st.swingHiAt = k; }
      if (isL) { st.swingLo = cs[k]!.low; st.swingLoAt = k; }
    }
    if (Number.isNaN(st.prevClose)) return;
    const levels = [st.prevClose, st.weekOpen, ...(p.usePrevOpen ? [st.prevOpen] : [])];

    if (st.phase === 0) {
      if (levels.some((lv) => bar.low - p.touch <= lv && lv <= bar.high + p.touch)) { st.phase = 1; st.armedAt = j; }
      return;
    }
    if (st.phase === 1) {
      if (j - st.armedAt >= p.window) { st.phase = 0; return; }
      const prev = cs[j - 1]!;
      if (st.swingHiAt >= 0 && bar.close > st.swingHi && prev.high <= st.swingHi) {
        let prot = Infinity; for (let q = st.swingHiAt; q <= j; q++) prot = Math.min(prot, cs[q]!.low);
        Object.assign(st, { phase: 2, dir: 1, brk: st.swingHi, prot, bosAt: j });
      } else if (st.swingLoAt >= 0 && bar.close < st.swingLo && prev.low >= st.swingLo) {
        let prot = -Infinity; for (let q = st.swingLoAt; q <= j; q++) prot = Math.max(prot, cs[q]!.high);
        Object.assign(st, { phase: 2, dir: -1, brk: st.swingLo, prot, bosAt: j });
      }
      return;
    }
    // phase 2: waiting for the retest
    if (j - st.bosAt >= p.retestWindow) { st.phase = 0; return; }
    if ((st.dir === 1 && bar.close < st.prot) || (st.dir === -1 && bar.close > st.prot)) { st.phase = 0; return; }
    const retest = st.dir === 1 ? bar.low <= st.brk + p.retestTol && bar.close > st.brk : bar.high >= st.brk - p.retestTol && bar.close < st.brk;
    if (!retest) return;
    st.phase = 0;
    const entryTime = next?.time ?? bar.time + 60;
    const { hour, weekday } = serverClock(entryTime);
    if ((p.skipFriday && weekday === 5) || hour >= p.lateHour) return;
    const stop = st.dir === 1 ? st.prot - p.stopBuf : st.prot + p.stopBuf;
    const risk = Math.abs(bar.close - stop);
    if (risk < p.minStop || risk >= p.maxStop || (st.dir === 1 ? bar.close <= stop : bar.close >= stop)) return;
    if (st.dir === 1) ctx.buy({ sl: stop, tpR: p.tpR, tag: "Weekly BOS buy" });
    else ctx.sell({ sl: stop, tpR: p.tpR, tag: "Weekly BOS sell" });
  },
});

const state = runState(() => ({
  week: -1, weekOpen: NaN, prevOpen: NaN, prevClose: NaN,
  swingHi: NaN, swingHiAt: -1, swingLo: NaN, swingLoAt: -1,
  phase: 0, armedAt: 0, dir: 0, brk: 0, prot: 0, bosAt: 0,
}));
