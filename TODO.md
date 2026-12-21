# ChartLab to-do

## Tomorrow (Wed 2026-12-23)

- **Make my bots private, and the ICY revised entries indicator with them.** Other people are going to use ChartLab.
  - Why it matters now: the bots (`bots/` package) are bundled into the public website's JavaScript.
    Anyone opening chartlabs.pages.dev can run ICY revised and the other bots, and can read their full
    rules in the page source. The "ICY revised entries" option in the Indicators list is visible to everyone.
  - Goal: the public site keeps the free tools (chart, indicators, drawings, replay, user-written bots).
    My bots and the bot-entries indicator are only available to me (later: to paying users).
  - To decide: how I sign in (e.g. Cloudflare Access on a private route, or an account login), and where
    private bots run (server side, or a separate bot bundle that is only served after sign-in), so their
    code never ships in the public bundle.
  - Check the GitHub repo (Heidi345336/chartlab) is private, since `bots/` source is in it.

## Later

- "Trades like me" tool (proposed, not started): record my replay trades and Take/Skip on each bot trade,
  save the chart conditions at each decision, compare with the bot, then fit and backtest a version that trades like me.
