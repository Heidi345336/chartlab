"""Exports M1 candles from a running MetaTrader 5 terminal to a ChartLab CSV.

Needs: pip install MetaTrader5 pandas   (Windows, MT5 terminal installed and logged in)
Usage: python mt5_export.py SYMBOL START_YEAR out.csv
Requests month by month, because one large copy_rates_range call can silently return nothing.
"""
import sys
from datetime import datetime, timezone
import MetaTrader5 as mt5
import pandas as pd

symbol, start_year, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
if not mt5.initialize():
    sys.exit(f"Could not connect to MT5: {mt5.last_error()}. Is the terminal open and logged in?")
info = mt5.symbol_info(symbol)
if info is None:
    sys.exit(f"MT5 doesn't know the symbol {symbol}.")
point = info.point
frames = []
now = datetime.now(timezone.utc)
y, m = start_year, 1
while (y, m) <= (now.year, now.month):
    start = datetime(y, m, 1, tzinfo=timezone.utc)
    y2, m2 = (y + 1, 1) if m == 12 else (y, m + 1)
    rates = mt5.copy_rates_range(symbol, mt5.TIMEFRAME_M1, start, datetime(y2, m2, 1, tzinfo=timezone.utc))
    if rates is not None and len(rates):
        frames.append(pd.DataFrame(rates))
    y, m = y2, m2
mt5.shutdown()
if not frames:
    sys.exit("MT5 returned no bars. Open the symbol's chart in MT5 so it downloads history, then retry.")
df = pd.concat(frames).drop_duplicates("time").sort_values("time")
df["spread"] = df["spread"] * point
df[["time", "open", "high", "low", "close", "spread"]].to_csv(out, index=False)
print(f"Wrote {len(df)} bars to {out}")
