// HTTP layer: validation and request/response only. All work is done in services.
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { TIMEFRAMES, type Timeframe } from "@chartlab/contract";
import * as market from "../services/marketService.js";
import * as backtest from "../services/backtestService.js";

const tf = z.enum(TIMEFRAMES as unknown as [Timeframe, ...Timeframe[]]);
const symbol = z.string().min(1).max(40);

const candlesQuery = z.object({ symbol, timeframe: tf, limit: z.coerce.number().int().min(1).max(50000).default(3000), to: z.coerce.number().optional() });
const indicatorsBody = z.object({
  symbol, timeframe: tf, limit: z.number().int().min(1).max(50000), to: z.number().optional(),
  specs: z.array(z.object({ id: z.string(), kind: z.enum(["EMA", "SMA", "ATR", "RSI", "BB", "LEVELS"]), period: z.number().int().min(1).max(1000), mult: z.number().positive().optional(), color: z.string().optional(), levelsTf: z.enum(["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1"]).optional(), levels: z.array(z.enum(["pO", "pH", "pL", "pC", "cO", "cH", "cL", "cC"])).max(8).optional() })).max(20),
});
const backtestBody = z.object({
  symbol, timeframe: tf, botId: z.string(), code: z.string().max(200_000).optional(), inputs: z.record(z.number()),
  from: z.number().optional(), to: z.number().optional(),
  costs: z.object({ useBarSpread: z.boolean(), fixedSpread: z.number().min(0), commission: z.number().min(0), slippage: z.number().min(0) }),
});
const newsQuery = z.object({ symbol, from: z.coerce.number(), to: z.coerce.number() });
const importQuery = z.object({ symbol, timeframe: tf });

function fail(reply: FastifyReply, e: unknown) {
  if (e instanceof z.ZodError) return reply.code(400).send({ error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  if (e instanceof market.UserError) return reply.code(400).send({ error: e.message });
  reply.log.error(e);
  return reply.code(500).send({ error: "Something went wrong on the server. Check the server window for details." });
}

export function registerRoutes(app: FastifyInstance): void {
  app.get("/api/symbols", async () => market.symbols());

  app.get("/api/candles", async (req, reply) => {
    try { const q = candlesQuery.parse(req.query); return market.candles(q.symbol, q.timeframe, q.limit, q.to); } catch (e) { return fail(reply, e); }
  });

  app.post("/api/indicators", async (req, reply) => {
    try { const b = indicatorsBody.parse(req.body); return market.indicators(b.symbol, b.timeframe, b.limit, b.specs, b.to); } catch (e) { return fail(reply, e); }
  });

  app.post("/api/import", async (req, reply) => {
    try {
      const q = importQuery.parse(req.query);
      if (typeof req.body !== "string") throw new market.UserError("Send the CSV file as the request body.");
      return market.importCsv(q.symbol.toUpperCase(), q.timeframe, req.body);
    } catch (e) { return fail(reply, e); }
  });

  app.get("/api/news", async (req, reply) => {
    try { const q = newsQuery.parse(req.query); return market.news(q.symbol, q.from, q.to); } catch (e) { return fail(reply, e); }
  });

  app.get("/api/bots", async () => backtest.listBots());

  app.post("/api/backtests", async (req, reply) => {
    try { return backtest.run(backtestBody.parse(req.body)); } catch (e) { return fail(reply, e); }
  });

  app.get("/api/backtests", async () => backtest.runs());

  app.get("/api/backtests/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = backtest.runById(id);
    return r ?? reply.code(404).send({ error: "Run not found." });
  });
}
