import type { Api } from "./apiTypes.js";
import { serverApi } from "./serverApi.js";
import { browserApi } from "./local/browserApi.js";

export type { SymbolEntry } from "./apiTypes.js";

/** The hosted site (built with --mode static) runs everything in the browser; the local app uses the server. */
export const api: Api = import.meta.env.MODE === "static" ? browserApi : serverApi;
