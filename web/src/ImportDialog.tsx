import { useState } from "react";
import { TIMEFRAMES, type Timeframe } from "@chartlab/contract";
import { api } from "./api.js";

export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: (symbol: string) => void }) {
  const [symbol, setSymbol] = useState("");
  const [tf, setTf] = useState<Timeframe>("M1");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    if (!file || !symbol.trim()) { setError("Pick a file and type the symbol name."); return; }
    setBusy(true); setError(null);
    try { const r = await api.importCsv(symbol.trim(), tf, file); onImported(r.symbol); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Import market data (CSV)</h3>
        <p className="hint">Columns: time, open, high, low, close, and optionally spread. Time can be unix seconds or a date like 2024-01-02 13:00 (UTC). MT5 exports work too. Importing into an existing symbol merges the bars.</p>
        <label>Symbol<input value={symbol} placeholder="XAUUSD" onChange={(e) => setSymbol(e.target.value)} /></label>
        <label>Bar size in the file
          <select value={tf} onChange={(e) => setTf(e.target.value as Timeframe)}>{TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <label>File<input type="file" accept=".csv,.txt,.tsv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        {error && <div className="error">{error}</div>}
        <div className="row">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy} onClick={() => void go()}>{busy ? "Importing…" : "Import"}</button>
        </div>
      </div>
    </div>
  );
}
