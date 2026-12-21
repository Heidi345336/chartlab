// Browser storage (IndexedDB): imported candles and saved runs stay on the user's own computer.
import type { BacktestResult, Timeframe } from "@chartlab/contract";

export interface StoredSymbol { symbol: string; baseTimeframe: Timeframe; data: Float64Array }

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open("chartlab", 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("symbols", { keyPath: "symbol" });
    req.result.createObjectStore("runs", { keyPath: "id" });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error("Couldn't open browser storage."));
});
let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= open());

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const r = fn(d.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("Browser storage error."));
  }));
}

export const getSymbol = (s: string) => tx<StoredSymbol | undefined>("symbols", "readonly", (o) => o.get(s) as IDBRequest<StoredSymbol | undefined>);
export const allSymbols = () => tx<StoredSymbol[]>("symbols", "readonly", (o) => o.getAll() as IDBRequest<StoredSymbol[]>);
export const putSymbol = (v: StoredSymbol) => tx("symbols", "readwrite", (o) => o.put(v));
export const putRun = (r: BacktestResult) => tx("runs", "readwrite", (o) => o.put(r));
export const getRun = (id: string) => tx<BacktestResult | undefined>("runs", "readonly", (o) => o.get(id) as IDBRequest<BacktestResult | undefined>);
export const allRuns = () => tx<BacktestResult[]>("runs", "readonly", (o) => o.getAll() as IDBRequest<BacktestResult[]>);
