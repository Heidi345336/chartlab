import { ChartTargetToggle, type ChartTarget } from "./ChartTarget.js";
import { useState } from "react";
import type { useReplay } from "./useReplay.js";
import { DatePicker } from "./DatePicker.js";
import { RISK_PCT, START_BALANCE } from "./useReplay.js";
import { useDrag } from "./useDrag.js";

type R = ReturnType<typeof useReplay>;
const fmt = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`;
const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD" });

/** Floating controls for replay: play, step, speed, Buy/Sell/Close, and the account. */
const JUMPS: { label: string; sec: number }[] = [
  { label: "Bar", sec: 0 }, { label: "1 hour", sec: 3600 }, { label: "4 hours", sec: 14400 }, { label: "1 day", sec: 86400 }, { label: "1 week", sec: 604800 },
];

export function ReplayBar({ r, time, onRestart, onRepick, target, onTarget, charts = 1 }: { r: R; time: number | undefined; onRestart: (t: number) => void; onRepick: () => void; target?: ChartTarget; onTarget?: (t: ChartTarget) => void; charts?: number }) {
  const { s } = r;
  const [jump, setJump] = useState(0);
  const [day, setDay] = useState("");
  const [hour, setHour] = useState("00:00");
  const net = s.trades.reduce((a, t) => a + t.r, 0);
  const wins = s.trades.filter((t) => t.r > 0).length;
  const { style, handle } = useDrag("chartlab.replayBarPos");
  const [hidden, setHidden] = useState(() => localStorage.getItem("chartlab.replayBarHidden") === "1");
  const hide = (h: boolean) => { setHidden(h); try { localStorage.setItem("chartlab.replayBarHidden", h ? "1" : "0"); } catch { /* ignore */ } };
  if (hidden) {
    return (
      <div className="replay-bar rp-mini" style={style}>
        <b {...handle} className="rp-title drag-handle">⠿ REPLAY</b>
        <span className="rp-time">{time ? new Date(time * 1000).toISOString().slice(0, 16).replace("T", " ") : ""}</span>
        <button className="rp-next" title="Replay further (→ key)" onClick={() => r.advance(jump)}>Next ▶|</button>
        <button title="Show the replay bar" onClick={() => hide(false)}>Show ▴</button>
      </div>
    );
  }
  return (
    <div className="replay-bar" style={style}>
      <div className="rp-row">
        <b {...handle} className="rp-title drag-handle">⠿ REPLAY</b>
        {target && onTarget && <ChartTargetToggle value={target} onChange={onTarget} charts={charts} />}
        <span className="rp-time">{time ? new Date(time * 1000).toISOString().slice(0, 16).replace("T", " ") : ""} UTC</span>
        <button className="rp-back" title="Go back: shows the whole chart again so you can click a different bar to replay from" onClick={onRepick}>◀ Back</button>
        <button title="Play / pause (Space)" onClick={() => r.setPlaying(!s.playing)}>{s.playing ? "❚❚" : "▶"}</button>
        <button className="rp-next" title="Replay further: show the next bar, or jump by the amount picked next to it (→ key)" onClick={() => r.advance(jump)}>Next ▶|</button>
        <select value={jump} title="How far ▶| and → jump" onChange={(e) => setJump(Number(e.target.value))}>
          {JUMPS.map((j) => <option key={j.sec} value={j.sec}>+{j.label}</option>)}
        </select>
        <select value={s.speed} onChange={(e) => r.setSpeed(Number(e.target.value))} title="Bars per second">
          {[0.25, 0.5, 1, 2, 5, 10, 20].map((v) => <option key={v} value={v}>{v === 0.25 ? "¼" : v === 0.5 ? "½" : v}x</option>)}
        </select>
        <span className="rp-sep" />
        {s.pos
          ? <><span className={`rp-open ${r.openRNow >= 0 ? "pos" : "neg"}`}>{s.pos.side === "long" ? "LONG" : "SHORT"} {fmt(r.openRNow)}</span>
              <button className="rp-close" onClick={r.closeNow}>Close</button></>
          : <><button className="rp-buy" title="Buy at this bar's close (B)" onClick={() => r.order("long")}>Buy</button>
              <button className="rp-sell" title="Sell at this bar's close (S)" onClick={() => r.order("short")}>Sell</button></>}
        <span className="rp-sep" />
        <span title={`Starts at ${money(START_BALANCE)}, risking ${RISK_PCT}% a trade`}>{money(s.balance)}</span>
        <span className="rp-stats">{s.trades.length} trades · {s.trades.length ? Math.round((wins / s.trades.length) * 100) : 0}% won · <b className={net >= 0 ? "pos" : "neg"}>{fmt(net)}</b></span>
        <button title="Hide the replay bar (it shrinks to a small strip)" onClick={() => hide(true)}>Hide ▾</button>
        <button className="rp-exit" onClick={r.stop}>Exit replay</button>
      </div>
      {s.trades.length > 0 && (
        <div className="rp-trades">
          {s.trades.slice(-8).reverse().map((t) => (
            <span key={t.id} className={t.r >= 0 ? "pos" : "neg"} title={`${t.side} ${t.exitReason.toUpperCase()} after ${t.bars} bars`}>#{t.id} {t.side === "long" ? "▲" : "▼"} {fmt(t.r)}</span>
          ))}
        </div>
      )}
      <div className="rp-row rp-start">
        <span>Start at</span>
        <DatePicker value={day} onChange={setDay} placeholder="Date" />
        <input type="time" value={hour} onChange={(e) => setHour(e.target.value)} />
        <span className="rp-utc">UTC</span>
        <button disabled={!day} onClick={() => onRestart(Date.parse(`${day}T${hour || "00:00"}:00Z`) / 1000)}>Start here</button>
      </div>
      <div className="rp-help">Buy or Sell opens at this bar's close with a stop and a 2R target · drag the red and green lines to move them · Space plays, → jumps</div>
    </div>
  );
}
