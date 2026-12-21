import type { Metrics, Trade, YearStats } from "@chartlab/contract";

export function computeMetrics(trades: readonly Trade[], barSeconds: number): Metrics {
  const n = trades.length;
  const rs = trades.map((t) => t.r);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r <= 0);
  const netR = rs.reduce((a, b) => a + b, 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = -losses.reduce((a, b) => a + b, 0);

  let peak = 0, eq = 0, maxDd = 0, streak = 0, worst = 0;
  for (const r of rs) {
    eq += r;
    if (eq > peak) peak = eq;
    if (peak - eq > maxDd) maxDd = peak - eq;
    streak = r <= 0 ? streak + 1 : 0;
    if (streak > worst) worst = streak;
  }

  const top10 = [...rs].sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0);
  const avgBars = n ? trades.reduce((a, t) => a + t.bars, 0) / n : 0;

  const years = new Map<number, Trade[]>();
  for (const t of trades) {
    const y = new Date(t.entryTime * 1000).getUTCFullYear();
    const list = years.get(y) ?? [];
    list.push(t);
    years.set(y, list);
  }
  const byYear: YearStats[] = [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, ts]) => ({
    year,
    trades: ts.length,
    winRate: ts.filter((t) => t.r > 0).length / ts.length,
    netR: ts.reduce((a, t) => a + t.r, 0),
  }));

  return {
    trades: n,
    winRate: n ? wins.length / n : 0,
    netR,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    maxDrawdownR: maxDd,
    worstLosingStreak: worst,
    avgR: n ? netR / n : 0,
    avgHoldBars: avgBars,
    avgHoldHours: (avgBars * barSeconds) / 3600,
    netRWithoutTop10: netR - top10,
    byYear,
  };
}
