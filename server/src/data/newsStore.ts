// Data access: economic calendar (data/news.json, UTC, sorted). Made by scripts/convert_news.py.
import fs from "node:fs";
import path from "node:path";
import type { NewsEvent } from "@chartlab/contract";
import { DATA_DIR } from "../config.js";

export const NEWS_FILE = path.join(DATA_DIR, "news.json");
let cache: NewsEvent[] | null = null;

export function allNews(): NewsEvent[] {
  if (!cache) cache = fs.existsSync(NEWS_FILE) ? (JSON.parse(fs.readFileSync(NEWS_FILE, "utf8")) as NewsEvent[]) : [];
  return cache;
}
