"""Downloads Dukascopy's free M1 bid candles for one instrument into a ChartLab CSV (time,open,high,low,close,spread).

Reads the public day files datafeed.dukascopy.com/datafeed/<SYM>/<YYYY>/<MM-1>/<DD>/BID_candles_min_1.bi5
(LZMA, 24-byte records: seconds into the day, open, close, low, high as int32 points, volume float32).
Times are UTC. No spread column: set a fixed spread in the backtest panel.
Each day is cached under data/duka/cache, so a stopped or throttled run resumes where it left off.
Usage: python dukascopy_m1.py SYMBOL FROM_DATE out.csv     e.g. GBPUSD 2016-01-01 data/duka/gbpusd_m1.csv
"""
import csv, lzma, struct, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

DUKA = {"XAUUSD": ("XAUUSD", 1000), "US30": ("USA30IDXUSD", 1000), "USDJPY": ("USDJPY", 1000)}
sym, start, out = sys.argv[1].upper(), date.fromisoformat(sys.argv[2]), sys.argv[3]
code, factor = DUKA.get(sym, (sym, 100000))
today = datetime.now(timezone.utc).date()
cache = Path(out).parent / "cache" / sym
cache.mkdir(parents=True, exist_ok=True)

def fetch(d: date) -> bytes | None:
    """Raw day file, from cache when possible. None when the server keeps failing (retried on the next run)."""
    f = cache / f"{d.isoformat()}.bi5"
    if f.exists(): return f.read_bytes()
    url = f"https://datafeed.dukascopy.com/datafeed/{code}/{d.year}/{d.month - 1:02d}/{d.day:02d}/BID_candles_min_1.bi5"
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "chartlab-data"}), timeout=30) as r:
                raw = r.read()
            if d < today: f.write_bytes(raw)  # today's file is still growing
            time.sleep(0.15)
            return raw
        except urllib.error.HTTPError as e:
            if e.code == 404:
                if d < today: f.write_bytes(b"")
                return b""
        except Exception:
            pass
        time.sleep(min(60, 3 * 2 ** attempt))
    return None

days = [start + timedelta(n) for n in range((today - start).days + 1)]
days = [d for d in days if d.weekday() != 5]  # no Saturday trading
with ThreadPoolExecutor(3) as ex:
    raws = list(ex.map(fetch, days))
missing = [d for d, r in zip(days, raws) if r is None]
n = 0
with open(out, "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["time", "open", "high", "low", "close", "spread"])
    for d, raw in zip(days, raws):
        if not raw: continue
        base = int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp())
        for off, o, c, l, h, v in struct.iter_unpack(">5if", lzma.decompress(raw)):
            if v <= 0: continue  # filler minutes with no trading
            w.writerow([base + off, round(o / factor, 6), round(h / factor, 6), round(l / factor, 6), round(c / factor, 6), 0]); n += 1
print(f"{sym}: wrote {n} bars to {out}" + (f"; {len(missing)} days failed, run again to fill them" if missing else ""))
