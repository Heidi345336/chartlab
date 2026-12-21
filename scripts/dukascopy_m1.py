"""Downloads Dukascopy's free M1 bid candles for one instrument into a ChartLab CSV (time,open,high,low,close,spread).

Reads the public day files datafeed.dukascopy.com/datafeed/<SYM>/<YYYY>/<MM-1>/<DD>/BID_candles_min_1.bi5
(LZMA, 24-byte records: seconds into the day, open, close, low, high as int32 points, volume float32).
Times are UTC. No spread column: set a fixed spread in the backtest panel.
Usage: python dukascopy_m1.py SYMBOL FROM_DATE out.csv     e.g. GBPUSD 2016-01-01 data/duka/gbpusd_m1.csv
"""
import csv, lzma, struct, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

DUKA = {"XAUUSD": ("XAUUSD", 1000), "US30": ("USA30IDXUSD", 1000), "USDJPY": ("USDJPY", 1000)}
sym, start, out = sys.argv[1].upper(), date.fromisoformat(sys.argv[2]), sys.argv[3]
code, factor = DUKA.get(sym, (sym, 100000))
today = datetime.now(timezone.utc).date()

def fetch(d: date):
    url = f"https://datafeed.dukascopy.com/datafeed/{code}/{d.year}/{d.month - 1:02d}/{d.day:02d}/BID_candles_min_1.bi5"
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "chartlab-data"}), timeout=30) as r:
                raw = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code == 404: return []
            time.sleep(2 * (attempt + 1))
        except Exception:
            time.sleep(2 * (attempt + 1))
    else:
        raise RuntimeError(f"failed {url}")
    if not raw: return []
    data = lzma.decompress(raw)
    base = int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp())
    rows = []
    for off, o, c, l, h, v in struct.iter_unpack(">5if", data):
        if v <= 0: continue  # flat filler minutes with no trading
        rows.append((base + off, o / factor, h / factor, l / factor, c / factor))
    return rows

days = [start + timedelta(n) for n in range((today - start).days + 1)]
days = [d for d in days if d.weekday() != 5]  # no Saturday trading
with ThreadPoolExecutor(12) as ex:
    results = list(ex.map(fetch, days))
n = 0
with open(out, "w", newline="") as f:
    w = csv.writer(f); w.writerow(["time", "open", "high", "low", "close", "spread"])
    for rows in results:
        for r in rows: w.writerow([r[0], *(round(x, 6) for x in r[1:]), 0]); n += 1
print(f"{sym}: wrote {n} bars to {out}")
