// Turns bot code a user pasted (TypeScript or JavaScript, same API as the built-in bots) into a runnable bot.
// The code runs in the user's own browser (or their own local server); it only sees the bot API.
import { transform } from "sucrase";
import type { BotDefinition } from "@chartlab/contract";
import { isPine, pineBot } from "./pine.js";

export const BOT_TEMPLATE = `import { defineBot } from "@chartlab/contract";

// Your bot. onBar runs once per closed bar; orders fill from the next bar.
// ctx gives you: bar, candles, index, position, ema/sma/atr/rsi(period, barsBack),
// crossOver/crossUnder, buy/sell({ slDistance, tpR, tag }), close().
export default defineBot({
  name: "My RSI bot",
  description: "Buys when RSI drops below the low level, sells above the high level.",
  inputs: { rsiPeriod: 14, low: 30, high: 70, atrPeriod: 14, slAtr: 1.5, tpR: 2 },
  onBar(ctx) {
    const { rsiPeriod, low, high, atrPeriod, slAtr, tpR } = ctx.inputs;
    const r = ctx.rsi(rsiPeriod), a = ctx.atr(atrPeriod);
    if (r === null || a === null || ctx.position) return;
    if (r < low) ctx.buy({ slDistance: a * slAtr, tpR, tag: "RSI low" });
    else if (r > high) ctx.sell({ slDistance: a * slAtr, tpR, tag: "RSI high" });
  },
});
`;

/** Compiles bot code. Throws an Error with a plain message when the code is not a valid bot. */
export function compileBot(code: string, id: string): BotDefinition {
  if (isPine(code)) return pineBot(code, id);
  let js: string;
  try {
    js = transform(code, { transforms: ["typescript", "imports"] }).code;
  } catch (e) {
    throw new Error(`Your code has a syntax error: ${e instanceof Error ? e.message : String(e)}`);
  }
  let captured: unknown = null;
  const defineBot = (d: unknown) => { captured = d; return d; };
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const req = (name: string) => {
    if (name === "@chartlab/contract") return { defineBot };
    throw new Error(`Bots can't import "${name}". Use only the ctx functions.`);
  };
  try {
    new Function("require", "module", "exports", "defineBot", js)(req, mod, mod.exports, defineBot);
  } catch (e) {
    throw new Error(`Your code failed to load: ${e instanceof Error ? e.message : String(e)}`);
  }
  const b = (mod.exports.default ?? captured) as Partial<BotDefinition> | null;
  if (!b || typeof b !== "object") throw new Error("No bot found. Wrap your bot in defineBot({ ... }).");
  if (typeof b.onBar !== "function") throw new Error("Your bot needs an onBar(ctx) function.");
  const inputs = b.inputs ?? {};
  for (const [k, v] of Object.entries(inputs)) if (typeof v !== "number") throw new Error(`Input "${k}" must be a number.`);
  return { id, name: String(b.name ?? "My bot"), description: String(b.description ?? ""), inputs: inputs as Record<string, number>, onBar: b.onBar as BotDefinition["onBar"] };
}
