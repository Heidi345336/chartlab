// Writes the hosted site's market data: every symbol and timeframe, one file per UTC year
// (6 float64 per bar, well under Cloudflare's 25 MB file limit), plus a manifest.
// Run: npm run export:site -w server
import fs from "node:fs";
import path from "node:path";
import { TIMEFRAMES, TIMEFRAME_SECONDS } from "@chartlab/contract";
import { ROOT } from "../config.js";
import { series, symbols } from "../services/marketService.js";
import { NEWS_FILE } from "../data/newsStore.js";

const OUT = path.join(ROOT, "web", "public", "data");
fs.rmSync(OUT, { recursive: true, force: true });
const manifest: { symbol: string; baseTimeframe: string; firstTime: number; lastTime: number; chunks: Record<string, number[]> }[] = [];

for (const s of symbols()) {
  const chunks: Record<string, number[]> = {};
  for (const tf of TIMEFRAMES) {
    if (TIMEFRAME_SECONDS[tf] < TIMEFRAME_SECONDS[s.baseTimeframe]) continue;
    const cs = series(s.symbol, tf);
    const byYear = new Map<number, typeof cs>();
    for (const c of cs) {
      const y = new Date(c.time * 1000).getUTCFullYear();
      let list = byYear.get(y);
      if (!list) { list = []; byYear.set(y, list); }
      list.push(c);
    }
    const dir = path.join(OUT, s.symbol, tf);
    fs.mkdirSync(dir, { recursive: true });
    for (const [y, list] of byYear) {
      const a = new Float64Array(list.length * 6);
      list.forEach((c, i) => { const j = i * 6; a[j] = c.time; a[j + 1] = c.open; a[j + 2] = c.high; a[j + 3] = c.low; a[j + 4] = c.close; a[j + 5] = Math.round(c.spread * 1e6) / 1e6; });
      fs.writeFileSync(path.join(dir, `${y}.bin`), Buffer.from(a.buffer));
    }
    chunks[tf] = [...byYear.keys()].sort((x, y) => x - y);
    console.log(`${s.symbol} ${tf}: ${cs.length} bars, ${chunks[tf]!.length} files`);
  }
  manifest.push({ symbol: s.symbol, baseTimeframe: s.baseTimeframe, firstTime: s.firstTime, lastTime: s.lastTime, chunks });
}
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest));
if (fs.existsSync(NEWS_FILE)) fs.copyFileSync(NEWS_FILE, path.join(OUT, "news.json"));
console.log(`Done: ${OUT}`);
