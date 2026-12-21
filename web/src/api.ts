import type { Api } from "./apiTypes.js";
import { serverApi } from "./serverApi.js";
import { browserApi } from "./local/browserApi.js";

export type { SymbolEntry } from "./apiTypes.js";

/** Local app (Vite dev server, started by the launcher) talks to the ChartLab server.
 *  Any production build — the hosted site — runs everything in the browser. */
export const api: Api = import.meta.env.DEV ? serverApi : browserApi;
