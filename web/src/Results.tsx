import type { BacktestResult, Trade } from "@chartlab/contract";
import { PaneToggle } from "./PaneToggle.js";

const fmtTime = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
const px = (n: number) => n.toFixed(n < 20 ? 5 : n < 500 ? 3 : 2);
const r2 = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}`;

export function Results({ result, selected, onSelect, onSetup, open, onToggle }: { result: BacktestResult; selected: Trade | null; onSelect: (t: Trade) => void; onSetup: (time: number) => void; open: boolean; onToggle: () => void }) {
  const m = result.metrics;
  const tiles: [string, string, boolean?][] = [
    ["Trades", String(m.trades)],
    ["Win rate", `${(m.winRate * 100).toFixed(1)}%`],
    ["Net R", r2(m.netR), m.netR >= 0],
    ["Profit factor", m.profitFactor === null ? "—" : m.profitFactor.toFixed(2)],
    ["Max DD", `${m.maxDrawdownR.toFixed(2)}R`],
    ["Worst streak", `${m.worstLosingStreak} losses`],
    ["R / trade", r2(m.avgR), m.avgR >= 0],
    ["Avg hold", `${m.avgHoldHours.toFixed(1)}h (${m.avgHoldBars.toFixed(1)} bars)`],
    ["Net R w/o top 10", r2(m.netRWithoutTop10), m.netRWithoutTop10 >= 0],
  ];
  const req = result.request;

  return (
    <section className={`results ${open ? "" : "closed"}`}>
      <div className="results-head">
        <PaneToggle className="results-toggle" dir={open ? "down" : "up"} title={open ? "Hide the results" : "Show the results"} onClick={onToggle} />
        <b>{result.botName}</b> on {req.symbol} {req.timeframe} · {result.bars.toLocaleString()} bars ·
        inputs {Object.entries(req.inputs).map(([k, v]) => `${k}=${v}`).join(", ")}
      </div>
      <div className="tiles">
        {tiles.map(([k, v, good]) => (
          <div key={k} className={`tile ${good === undefined ? "" : good ? "good" : "bad"}`}><span>{k}</span><b>{v}</b></div>
        ))}
      </div>
      <div className="results-body">
        <table className="years">
          <thead><tr><th>Year</th><th>Trades</th><th>Win</th><th>Net R</th></tr></thead>
          <tbody>{m.byYear.map((y) => (
            <tr key={y.year}><td>{y.year}</td><td>{y.trades}</td><td>{(y.winRate * 100).toFixed(0)}%</td><td className={y.netR >= 0 ? "pos" : "neg"}>{r2(y.netR)}</td></tr>
          ))}</tbody>
        </table>
        <div className="trades">
          <table>
            <thead><tr><th>#</th><th>Side</th><th>Entry time</th><th>Entry</th><th>Exit time</th><th>Exit</th><th>Why</th><th>Bars</th><th>R</th></tr></thead>
            <tbody>{result.trades.map((t) => (
              <tr key={t.id} className={selected?.id === t.id ? "sel" : ""} onClick={() => onSelect(t)}>
                <td>{t.id}</td><td>{t.side}</td><td>{fmtTime(t.entryTime)}</td><td>{px(t.entryPrice)}</td>
                <td>{fmtTime(t.exitTime)}</td><td>{px(t.exitPrice)}</td><td>{t.exitReason.toUpperCase()}</td><td>{t.bars}</td>
                <td className={t.r >= 0 ? "pos" : "neg"}>{r2(t.r)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {result.setups && result.setups.length > 0 && (
          <div className="trades setups">
            <table>
              <thead><tr><th>Setup time</th><th>Step</th></tr></thead>
              <tbody>{result.setups.map((s, i) => (
                <tr key={i} className={`setup-${s.kind}`} onClick={() => onSetup(s.time)} title="Show on the chart">
                  <td>{fmtTime(s.time)}</td><td>{s.text}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
