"""Converts the MT5 export from scripts/mt5/ExportCalendarAll.mq5 (unix_time,currency,impact,event; all impact levels)
to ChartLab's data/news.json, in UTC.

MT5 calendar times are broker server time (New York + 7 h all year on this broker). The script checks that
against Nonfarm Payrolls (08:30 New York): if the raw times already put NFP at 08:30 New York they are UTC.
Usage: python convert_news_all.py <chartlab_calendar_all.csv> <out.json>
"""
import csv, json, sys
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

src, out = sys.argv[1], sys.argv[2]
ny = ZoneInfo("America/New_York")
rows = []
with open(src, newline="", encoding="utf-8", errors="replace") as f:
    for r in csv.reader(f):
        if not r or r[0].startswith("#") or r[0] == "time":
            continue
        rows.append((int(r[0]), r[1], r[2], r[3]))

def server_to_utc(t: int) -> int:
    naive = datetime.fromtimestamp(t, timezone.utc).replace(tzinfo=None) - timedelta(hours=7)
    return int(naive.replace(tzinfo=ny).astimezone(timezone.utc).timestamp())

def ny_clock(t: int) -> str:
    return datetime.fromtimestamp(t, timezone.utc).astimezone(ny).strftime("%H:%M")

nfps = [r[0] for r in rows if r[3] == "Nonfarm Payrolls"]
raw_is_utc = sum(ny_clock(t) == "08:30" for t in nfps) > len(nfps) / 2
conv = (lambda t: t) if raw_is_utc else server_to_utc
ok = sum(ny_clock(conv(t)) == "08:30" for t in nfps)
print(f"Times read as {'UTC' if raw_is_utc else 'server time (NY+7)'}; NFP at 08:30 New York: {ok}/{len(nfps)}")

events = sorted(({"time": conv(t), "currency": c, "impact": i, "title": e} for t, c, i, e in rows), key=lambda e: e["time"])
with open(out, "w", encoding="utf-8") as f:
    json.dump(events, f, separators=(",", ":"))
by = {}
for e in events:
    by[e["impact"]] = by.get(e["impact"], 0) + 1
print(f"Wrote {len(events)} events to {out}: {by}")
