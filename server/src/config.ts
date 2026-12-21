import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..", "..");
export const DATA_DIR = process.env.CHARTLAB_DATA_DIR ?? path.join(ROOT, "data");
export const PORT = Number(process.env.CHARTLAB_API_PORT ?? 5174);
