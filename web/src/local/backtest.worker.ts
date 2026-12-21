// Runs a backtest off the main thread so the page stays responsive.
import type { CostSettings, Metrics, Trade } from "@chartlab/contract";
import { compileBot, computeMetrics, runBacktest } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import { unpack } from "./pack.js";

export interface WorkerIn { data: Float64Array; botId: string; code?: string; inputs: Record<string, number>; costs: CostSettings; barSeconds: number }
export type WorkerOut = { ok: true; trades: Trade[]; equityR: number[]; metrics: Metrics } | { ok: false; error: string };

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const { data, botId, code, inputs, costs, barSeconds } = e.data;
  let out: WorkerOut;
  try {
    const bot = bots.find((b) => b.id === botId) ?? (code ? compileBot(code, botId) : undefined);
    if (!bot) throw new Error(`Unknown bot: ${botId}`);
    const { trades, equityR } = runBacktest(unpack(data), bot, inputs, costs);
    out = { ok: true, trades, equityR, metrics: computeMetrics(trades, barSeconds) };
  } catch (err) {
    out = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(out);
};
