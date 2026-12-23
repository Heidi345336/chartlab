# ChartLab

**Run it:** double-click `Start ChartLab.bat`, or run `npm run dev` in this folder. The app opens at http://localhost:5173.

A free, open-source charting and backtesting tool: candle charts, indicators, and bots written in TypeScript that you can backtest on your own data.

## What's in it
- **Chart:** candles from M1 to D1, with pan and zoom. Scrolling left loads older bars. Built on TradingView Lightweight Charts.
- **Indicators:** EMA, SMA, Bollinger Bands, RSI and ATR, with adjustable settings.
- **Backtester:** runs a bot bar by bar, with market, stop and limit orders, SL/TP, spread, commission and slippage.
- **Save chart:** the button at the top right keeps your chart (symbol, timeframe, indicators and drawings) in your own browser, so it opens the same way next time. Each person's chart stays on their own computer.
- **Results:** trades, win rate, net R, profit factor, max drawdown, worst losing streak, R per trade, average hold, net R without the top 10 trades, and a per-year breakdown. Click a trade to see it on the chart.

## Getting data in
- **CSV:** click *Import data* in the app. Columns: `time, open, high, low, close[, spread]`.
- **From MetaTrader 5:** run `python scripts/mt5_export.py XAUUSD 2020 xauusd.csv`, then import the CSV.
- **Large files** (hundreds of MB) import faster from the command line: `npm run import:autobot -w server -- <file.csv> <SYMBOL> M1`.

## Fill rules
Prices are bid prices; ask = bid + spread. A bot sees each bar after it closes. Its orders fill from the next bar on. If a bar hits both the SL and the TP, it counts as an SL. A gap past a stop fills at the open. One position at a time.

## Writing a bot
Add a file to `bots/src/` and list it in `bots/src/index.ts`:
```ts
import { defineBot } from "@chartlab/contract";
export const myBot = defineBot({
  id: "my-bot", name: "My Bot", description: "…", inputs: { period: 20 },
  onBar(ctx) {
    const e = ctx.ema(ctx.inputs.period);
    if (e !== null && !ctx.position && ctx.bar.close > e) ctx.buy({ slDistance: 2, tpR: 2 });
  },
});
```

## Project layout
| Folder | Job |
|---|---|
| `contract/` | Shared types used by every part |
| `engine/` | Indicators, backtest engine and metrics. Pure TypeScript with no I/O. Run `npm test` |
| `bots/` | Bots. Each one depends only on `contract/` |
| `server/` | API (`api/`) → services (`services/`) → data access (`data/`: candle files, SQLite runs) |
| `web/` | React + Vite user interface |

Licence: MIT.

## Hosted version (chartlabs.pages.dev)
The hosted site is the same app built to run entirely in the browser: data you import and runs you save stay in your own browser (IndexedDB), and backtests run in a Web Worker. Build it with `npm run build:site`; deploy with `npm run deploy` (first time: `npx wrangler login`). Live at https://chartlabs.pages.dev (Cloudflare Pages project `chartlabs`). Before deploying, export the market data for the site with `npm run export:site -w server`: it writes every symbol and timeframe as yearly files to `web/public/data/` (not in git), and the site downloads only the years being viewed.
