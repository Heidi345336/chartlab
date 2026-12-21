import type { useReplay } from "./useReplay.js";
import { RISK_PCT, START_BALANCE } from "./useReplay.js";

type R = ReturnType<typeof useReplay>;
const fmt = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`;
const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD" });

/** Floating controls for replay: play, step, speed, Buy/Sell/Close, and the account. */
export function ReplayBar({ r, time }: { r: R; time: number | undefined }) {
  const { s } = r;
  const net = s.trades.reduce((a, t) => a + t.r, 0);
  const wins = s.trades.filter((t) => t.r > 0).length;
  return (
    <div className="replay-bar">
      <div className="rp-row">
        <b className="rp-title">REPLAY</b>
        <span className="rp-time">{time ? new Date(time * 1000).toISOString().slice(0, 16).replace("T", " ") : ""} UTC</span>
        <button title="Play / pause (Space)" onClick={() => r.setPlaying(!s.playing)}>{s.playing ? "❚❚" : "▶"}</button>
        <button title="Next bar (→)" onClick={r.step}>▶|</button>
        <select value={s.speed} onChange={(e) => r.setSpeed(Number(e.target.value))} title="Bars per second">
          {[1, 2, 5, 10, 20].map((v) => <option key={v} value={v}>{v}x</option>)}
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
        <button className="rp-exit" onClick={r.stop}>Exit replay</button>
      </div>
      {s.trades.length > 0 && (
        <div className="rp-trades">
          {s.trades.slice(-8).reverse().map((t) => (
            <span key={t.id} className={t.r >= 0 ? "pos" : "neg"} title={`${t.side} ${t.exitReason.toUpperCase()} after ${t.bars} bars`}>#{t.id} {t.side === "long" ? "▲" : "▼"} {fmt(t.r)}</span>
          ))}
        </div>
      )}
      <div className="rp-help">Buy or Sell opens at this bar's close with a stop and a 2R target · drag the red and green lines to move them · Space plays, → steps</div>
    </div>
  );
}
