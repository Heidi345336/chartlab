import { defineBot } from "@chartlab/contract";

/** Sample bot: trend-following EMA cross. Stop = ATR multiple, target = R multiple. */
export const emaCross = defineBot({
  id: "ema-cross",
  name: "EMA Cross",
  description: "Buys when the fast EMA crosses above the slow EMA, sells on the cross below. Stop is a multiple of ATR, target a multiple of the risk.",
  inputs: { fast: 20, slow: 50, atrPeriod: 14, slAtr: 1.5, tpR: 2 },
  onBar(ctx) {
    const { fast, slow, atrPeriod, slAtr, tpR } = ctx.inputs;
    const a = ctx.atr(atrPeriod);
    if (a === null || ctx.position) return;
    const f = (b: number) => ctx.ema(fast, b);
    const s = (b: number) => ctx.ema(slow, b);
    if (ctx.crossOver(f, s)) ctx.buy({ slDistance: a * slAtr, tpR, tag: "cross up" });
    else if (ctx.crossUnder(f, s)) ctx.sell({ slDistance: a * slAtr, tpR, tag: "cross down" });
  },
});
