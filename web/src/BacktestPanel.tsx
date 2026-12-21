import { useEffect, useState } from "react";
import type { BacktestResult, BotInfo, CostSettings, Timeframe } from "@chartlab/contract";
import { api } from "./api.js";
import { DatePicker } from "./DatePicker.js";

interface Props { symbol: string; lastPrice: number | null; timeframe: Timeframe; onResult: (r: BacktestResult) => void; onError: (m: string) => void }

const toUnix = (d: string) => (d ? Date.parse(`${d}T00:00:00Z`) / 1000 : undefined);

/** Sensible starting costs by price level: FX pairs (~1.x) vs gold/indices. All in price units. */
function defaultCosts(price: number | null): CostSettings {
  if (price !== null && price < 20) return { useBarSpread: false, fixedSpread: 0.0001, commission: 0.00007, slippage: 0 };
  return { useBarSpread: true, fixedSpread: 0.3, commission: 0.06, slippage: 0 };
}

export function BacktestPanel({ symbol, lastPrice, timeframe, onResult, onError }: Props) {
  const [bots, setBots] = useState<BotInfo[]>([]);
  const [botId, setBotId] = useState("");
  const [inputs, setInputs] = useState<Record<string, number>>({});
  const [costs, setCosts] = useState<CostSettings>(defaultCosts(null));
  const isFx = lastPrice !== null && lastPrice < 20;
  // Reset costs when switching between FX and gold-type symbols.
  useEffect(() => { setCosts(defaultCosts(lastPrice)); }, [symbol, isFx]); // eslint-disable-line react-hooks/exhaustive-deps
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.bots().then((b) => { setBots(b); const f = b[0]; if (f) { setBotId(f.id); setInputs(f.inputs); } })
      .catch((e: unknown) => onError(e instanceof Error ? e.message : String(e)));
  }, [onError]);

  const bot = bots.find((b) => b.id === botId);

  const run = async () => {
    if (!symbol) { onError("Import some market data first."); return; }
    setBusy(true);
    try {
      const f = toUnix(from), t = toUnix(to);
      onResult(await api.runBacktest({ symbol, timeframe, botId, inputs, costs, ...(f !== undefined ? { from: f } : {}), ...(t !== undefined ? { to: t + 86399 } : {}) }));
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="panel">
      <h3>Backtest</h3>
      <label>Bot
        <select value={botId} onChange={(e) => { setBotId(e.target.value); setInputs(bots.find((b) => b.id === e.target.value)?.inputs ?? {}); }}>
          {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      {bot && <p className="hint">{bot.description}</p>}
      <div className="grid2">
        {Object.entries(inputs).map(([k, v]) => (
          <label key={k}>{k}<input type="number" step="any" value={v} onChange={(e) => setInputs({ ...inputs, [k]: Number(e.target.value) })} /></label>
        ))}
      </div>
      <h4>Dates (blank = all data)</h4>
      <div className="grid2">
        <label>From<DatePicker value={from} onChange={setFrom} placeholder="Start" /></label>
        <label>To<DatePicker value={to} onChange={setTo} placeholder="End" /></label>
      </div>
      <h4>Costs (price units)</h4>
      <label className="check"><input type="checkbox" checked={costs.useBarSpread} onChange={(e) => setCosts({ ...costs, useBarSpread: e.target.checked })} /> Use each bar's real spread</label>
      <div className="grid2">
        {!costs.useBarSpread && <label>Spread<input type="number" step="any" min={0} value={costs.fixedSpread} onChange={(e) => setCosts({ ...costs, fixedSpread: Number(e.target.value) })} /></label>}
        <label>Commission<input type="number" step="any" min={0} value={costs.commission} onChange={(e) => setCosts({ ...costs, commission: Number(e.target.value) })} /></label>
        <label>Slippage<input type="number" step="any" min={0} value={costs.slippage} onChange={(e) => setCosts({ ...costs, slippage: Number(e.target.value) })} /></label>
      </div>
      <button className="primary" disabled={busy || !botId} onClick={() => void run()}>{busy ? "Running…" : `Run on ${symbol || "—"} ${timeframe}`}</button>
    </div>
  );
}
