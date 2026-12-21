"""Converts an MT5/ForexFactory-style calendar CSV (time,currency,impact,event) to ChartLab's data/news.json.

The source times are broker server time, which runs New York time + 7 hours all year
(e.g. Nonfarm Payrolls at 15:30 = 08:30 New York). They are converted to UTC.
Usage: python convert_news.py <calendar.csv> <out.json>
"""
import csv, json, sys
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

src, out = sys.argv[1], sys.argv[2]
ny = ZoneInfo("America/New_York")
events = []
with open(src, newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        server = datetime.strptime(row["time"], "%Y.%m.%d %H:%M")
        utc = (server - timedelta(hours=7)).replace(tzinfo=ny).astimezone(timezone.utc)
        events.append({"time": int(utc.timestamp()), "currency": row["currency"], "impact": row["impact"], "title": row["event"]})
events.sort(key=lambda e: e["time"])
with open(out, "w", encoding="utf-8") as f:
    json.dump(events, f, separators=(",", ":"))
nfp = next(e for e in events if e["title"] == "Nonfarm Payrolls" and e["time"] > 1720000000)
print(f"Wrote {len(events)} events to {out}. Check: NFP {datetime.fromtimestamp(nfp['time'], timezone.utc)} UTC")
