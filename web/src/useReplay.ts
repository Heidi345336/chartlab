import { useCallback, useEffect, useRef, useState } from "react";
import type { Candle, Side, Trade } from "@chartlab/contract";
import { closeManual, openManual, openR, stepManual, type ManualCosts, type ManualPosition } from "@chartlab/engine";

export const START_BALANCE = 10_000;
export const RISK_PCT = 1;

export interface ReplayState {
  active: boolean; cut: number; playing: boolean; speed: number;
  pos: ManualPosition | null; trades: Trade[]; balance: number;
}

/** Replay: hides bars after `cut`, plays forward, and runs hand-placed trades bar by bar. */
export function useReplay(candles: Candle[], costs: ManualCosts, needMore: () => void) {
  const [s, setS] = useState<ReplayState>({ active: false, cut: 0, playing: false, speed: 2, pos: null, trades: [], balance: START_BALANCE });
  const cRef = useRef(candles); cRef.current = candles;
  const costRef = useRef(costs); costRef.current = costs;
  // Replay keeps its place by time: when older bars are added on the left, every index moves right by that many.
  const first = candles[0]?.time;
  const prevFirst = useRef(first);
  let shift = 0;
  if (prevFirst.current !== undefined && first !== undefined && first < prevFirst.current) {
    const i = candles.findIndex((c) => c.time === prevFirst.current);
    if (i > 0) shift = i;
  }
  useEffect(() => {
    if (shift) setS((r) => ({ ...r, cut: r.cut + shift, pos: r.pos ? { ...r.pos, entryIndex: r.pos.entryIndex + shift } : null }));
    prevFirst.current = first;
  }, [first]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useCallback((fromTime?: number) => {
    const cs = cRef.current;
    let cut = Math.max(0, cs.length - 300);
    if (fromTime !== undefined) { const i = cs.findIndex((c) => c.time >= fromTime); if (i >= 0) cut = i; }
    setS({ active: true, cut: Math.max(0, Math.min(cut, cs.length - 1)), playing: false, speed: s.speed, pos: null, trades: [], balance: START_BALANCE });
  }, [s.speed]);
  const stop = useCallback(() => setS((r) => ({ ...r, active: false, playing: false, pos: null })), []);

  /** Moves forward one bar, or `seconds` of time, checking the open position on every bar passed. */
  const advance = useCallback((seconds = 0) => setS((r) => {
    const cs = cRef.current;
    if (!r.active || r.cut >= cs.length - 1) return { ...r, playing: false };
    const target = (cs[r.cut]!.time) + seconds;
    let { cut, pos, trades, balance } = r;
    do {
      cut++;
      const bar = cs[cut]!;
      if (pos) {
        const t = stepManual(pos, trades.length + 1, bar, cut, costRef.current);
        if (t) { trades = [...trades, t]; balance += t.r * balance * RISK_PCT / 100; pos = null; }
      }
    } while (cut < cs.length - 1 && cs[cut + 1]!.time <= target);
    return { ...r, cut, pos, trades, balance };
  }), []);
  const step = useCallback(() => advance(0), [advance]);

  // Keep plenty of bars loaded ahead (a week of M1 is ~7,000 bars).
  useEffect(() => { if (s.active && s.cut >= candles.length - 8000) needMore(); }, [s.active, s.cut, candles.length, needMore]);
  useEffect(() => {
    if (!s.playing) return;
    const id = setInterval(step, 1000 / s.speed);
    return () => clearInterval(id);
  }, [s.playing, s.speed, step]);

  const order = useCallback((side: Side) => setS((r) => {
    const cs = cRef.current;
    if (!r.active || r.pos) return r;
    // Default stop: 1.5x the average range of the last 14 bars; target 2R. Drag the lines to change them.
    const from = Math.max(0, r.cut - 13);
    let sum = 0; for (let i = from; i <= r.cut; i++) sum += cs[i]!.high - cs[i]!.low;
    const dist = (sum / (r.cut - from + 1)) * 1.5 || cs[r.cut]!.close * 0.001;
    return { ...r, pos: openManual(side, cs[r.cut]!, r.cut, dist, 2, costRef.current) };
  }), []);
  const closeNow = useCallback(() => setS((r) => {
    if (!r.pos) return r;
    const t = closeManual(r.pos, r.trades.length + 1, cRef.current[r.cut]!, r.cut, costRef.current);
    return { ...r, pos: null, trades: [...r.trades, t], balance: r.balance + t.r * r.balance * RISK_PCT / 100 };
  }), []);
  /** Dragging SL changes the risk; R stays measured against the original risk at entry. */
  const moveLine = useCallback((id: string, price: number) => setS((r) => {
    if (!r.pos) return r;
    return { ...r, pos: id === "sl" ? { ...r.pos, sl: price } : { ...r.pos, tp: price } };
  }), []);

  const bar = candles[s.cut];
  const live = s.pos && bar ? openR(s.pos, bar, costs) : 0;
  return {
    s: shift ? { ...s, cut: s.cut + shift } : s, start, stop, step, advance, order, closeNow, moveLine, openRNow: live,
    setPlaying: (p: boolean) => setS((r) => ({ ...r, playing: p })),
    setSpeed: (v: number) => setS((r) => ({ ...r, speed: v })),
  };
}
