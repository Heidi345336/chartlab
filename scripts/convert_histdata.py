"""Converts HistData.com M1 files (DAT_ASCII_*_M1_*.csv and monthly .zip) to one ChartLab CSV.

HistData times are EST without daylight saving (UTC-5), so 5 hours are added to get UTC.
There is no spread column; set a fixed spread in the backtest panel.
Usage: python convert_histdata.py <folder> <out.csv>
"""
import io, sys, zipfile
from pathlib import Path
import pandas as pd

folder, out = Path(sys.argv[1]), sys.argv[2]
frames = []
def read(f):
    return pd.read_csv(f, sep=";", header=None, names=["dt", "open", "high", "low", "close", "vol"], dtype={"dt": str})
for p in sorted(folder.iterdir()):
    if p.suffix == ".csv":
        frames.append(read(p))
    elif p.suffix == ".zip":
        with zipfile.ZipFile(p) as z:
            for n in z.namelist():
                if n.lower().endswith(".csv"):
                    frames.append(read(io.BytesIO(z.read(n))))
df = pd.concat(frames)
t = pd.to_datetime(df["dt"], format="%Y%m%d %H%M%S") + pd.Timedelta(hours=5)
df["time"] = t.values.astype("datetime64[s]").astype("int64")
df["spread"] = 0
df = df.drop_duplicates("time").sort_values("time")
df[["time", "open", "high", "low", "close", "spread"]].to_csv(out, index=False)
print(f"Wrote {len(df)} bars to {out} ({t.min()} to {t.max()} UTC)")
