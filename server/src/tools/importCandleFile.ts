// Command line import: npm run import:autobot -w server -- <file.csv> <SYMBOL> <BASE_TIMEFRAME>
import fs from "node:fs";
import { TIMEFRAMES, type Timeframe } from "@chartlab/contract";
import { importCsv } from "../services/marketService.js";

const [file, symbol, tf = "M1"] = process.argv.slice(2);
if (!file || !symbol || !(TIMEFRAMES as readonly string[]).includes(tf)) {
  console.error("Usage: import <file.csv> <SYMBOL> [M1|M5|...]");
  process.exit(1);
}
const info = importCsv(symbol.toUpperCase(), tf as Timeframe, fs.readFileSync(file, "utf8"));
console.log(`Imported ${info.bars} bars of ${info.symbol} (${new Date(info.firstTime * 1000).toISOString()} to ${new Date(info.lastTime * 1000).toISOString()})`);
