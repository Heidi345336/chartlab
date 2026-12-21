// Writes the hosted site's sample file: npm run export:sample -w server -- XAUUSD M15
import fs from "node:fs";
import path from "node:path";
import type { Timeframe } from "@chartlab/contract";
import { ROOT } from "../config.js";
import { series } from "../services/marketService.js";

const [symbol = "XAUUSD", tf = "M15"] = process.argv.slice(2);
const cs = series(symbol, tf as Timeframe);
const a = new Float64Array(cs.length * 6);
cs.forEach((c, i) => { const j = i * 6; a[j] = c.time; a[j + 1] = c.open; a[j + 2] = c.high; a[j + 3] = c.low; a[j + 4] = c.close; a[j + 5] = Math.round(c.spread * 1000) / 1000; });
const out = path.join(ROOT, "web", "public", "sample", `${symbol}_${tf}.bin`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(a.buffer));
console.log(`Wrote ${cs.length} bars (${(a.byteLength / 1e6).toFixed(1)} MB) to ${out}`);
