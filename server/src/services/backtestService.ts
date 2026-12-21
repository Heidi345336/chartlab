// Business logic for running bots over market data.
import { randomUUID } from "node:crypto";
import { TIMEFRAME_SECONDS, type BacktestRequest, type BacktestResult, type BotInfo, type RunSummary } from "@chartlab/contract";
import { compileBot, computeMetrics, runBacktest } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import { getRun, listRuns, saveRun } from "../data/runStore.js";
import { series, UserError } from "./marketService.js";

export function listBots(): BotInfo[] {
  return bots.map((b) => ({ id: b.id, name: b.name, description: b.description, inputs: { ...b.inputs }, ...(b.rules ? { rules: b.rules } : {}) }));
}

export function run(req: BacktestRequest): BacktestResult {
  let bot = bots.find((b) => b.id === req.botId);
  if (!bot && req.code) { try { bot = compileBot(req.code, req.botId); } catch (e) { throw new UserError(e instanceof Error ? e.message : String(e)); } }
  if (!bot) throw new UserError(`Unknown bot: ${req.botId}`);
  const all = series(req.symbol, req.timeframe);
  const data = all.filter((c) => (req.from === undefined || c.time >= req.from) && (req.to === undefined || c.time <= req.to));
  if (data.length < 2) throw new UserError("Not enough bars in that date range.");
  const inputs = { ...bot.inputs, ...req.inputs };
  const { trades, equityR, setups } = runBacktest(data, bot, inputs, req.costs);
  const result: BacktestResult = {
    id: randomUUID(), createdAt: Date.now(), request: { ...req, inputs }, botName: bot.name, bars: data.length,
    trades, equityR, setups, metrics: computeMetrics(trades, TIMEFRAME_SECONDS[req.timeframe]),
  };
  saveRun(result);
  return result;
}

export const runs = (): RunSummary[] => listRuns();
export const runById = (id: string): BacktestResult | null => getRun(id);
