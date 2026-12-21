"""Exports AutoBot's cached XAUUSD M1 bars (data/mt5cache/XAUUSD_2020_2026.pkl) to a ChartLab CSV.

The cache stores M1 high/low/close/spread_px but no open, so open = previous bar's close.
Usage: python export_autobot_cache.py <path to pkl> <out.csv>
"""
import sys
import pandas as pd

src, out = sys.argv[1], sys.argv[2]
cache = pd.read_pickle(src)
m1 = cache[2] if isinstance(cache, tuple) else cache
df = pd.DataFrame({
    "time": pd.to_datetime(m1["t"]).values.astype("datetime64[s]").astype("int64"),
    "high": m1["high"], "low": m1["low"], "close": m1["close"], "spread": m1["spread_px"],
})
df["open"] = df["close"].shift(1).fillna(df["close"])
df["open"] = df["open"].clip(lower=df["low"], upper=df["high"])
df[["time", "open", "high", "low", "close", "spread"]].to_csv(out, index=False)
print(f"Wrote {len(df)} bars to {out}")
