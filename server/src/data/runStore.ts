// Data access: saved backtest runs in SQLite (Node's built-in driver, no native build needed).
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BacktestResult, RunSummary } from "@chartlab/contract";
import { DATA_DIR } from "../config.js";

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "runs.sqlite"));
db.exec(`CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, bot_name TEXT NOT NULL, symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL, trades INTEGER NOT NULL, net_r REAL NOT NULL, body TEXT NOT NULL)`);

export function saveRun(r: BacktestResult): void {
  db.prepare("INSERT INTO runs VALUES (?,?,?,?,?,?,?,?)").run(
    r.id, r.createdAt, r.botName, r.request.symbol, r.request.timeframe, r.metrics.trades, r.metrics.netR, JSON.stringify(r),
  );
}

export function listRuns(limit = 50): RunSummary[] {
  const rows = db.prepare("SELECT id, created_at, bot_name, symbol, timeframe, trades, net_r FROM runs ORDER BY created_at DESC LIMIT ?").all(limit);
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id), createdAt: Number(r.created_at), botName: String(r.bot_name), symbol: String(r.symbol),
      timeframe: String(r.timeframe) as RunSummary["timeframe"], trades: Number(r.trades), netR: Number(r.net_r),
    };
  });
}

export function getRun(id: string): BacktestResult | null {
  const row = db.prepare("SELECT body FROM runs WHERE id = ?").get(id) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as BacktestResult) : null;
}
