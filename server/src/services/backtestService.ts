// Business logic for running bots over market data.
import { randomUUID } from "node:crypto";
import { TIMEFRAME_SECONDS, type BacktestRequest, type BacktestResult, type BotInfo, type RunSummary } from "@chartlab/contract";
import { computeMetrics, runBacktest } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import { getRun, listRuns, saveRun } from "../data/runStore.js";
import { series, UserError } from "./marketService.js";

export function listBots(): BotInfo[] {
  return bots.map((b) => ({ id: b.id, name: b.name, description: b.description, inputs: { ...b.inputs } }));
}

export function run(req: BacktestRequest): BacktestResult {
  const bot = bots.find((b) => b.id === req.botId);
  if (!bot) throw new UserError(`Unknown bot: ${req.botId}`);
  const all = series(req.symbol, req.timeframe);
  const data = all.filter((c) => (req.from === undefined || c.time >= req.from) && (req.to === undefined || c.time <= req.to));
  if (data.length < 2) throw new UserError("Not enough bars in that date range.");
  const inputs = { ...bot.inputs, ...req.inputs };
  const { trades, equityR } = runBacktest(data, bot, inputs, req.costs);
  const result: BacktestResult = {
    id: randomUUID(), createdAt: Date.now(), request: { ...req, inputs }, botName: bot.name, bars: data.length,
    trades, equityR, metrics: computeMetrics(trades, TIMEFRAME_SECONDS[req.timeframe]),
  };
  saveRun(result);
  return result;
}

export const runs = (): RunSummary[] => listRuns();
export const runById = (id: string): BacktestResult | null => getRun(id);
