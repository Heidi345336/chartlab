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

- **Judgement bot that I can teach** (decided 2026-12-22). Lives in the private area with my bots.
  1. Teach mode in replay: the replay stops at each ICY revised setup and shows the planned entry, stop and target.
     I click Take or Skip, optionally with a reason (sideways, too late, stop too wide, against the 4H, news, other).
     I can also add trades the bot missed, and close trades myself, so my exits are recorded too.
  2. Every decision saves a snapshot of the chart: EMA20/50 gap and slope on 4H, 1H, 15m and 5m, distance from
     the EMAs, recent swings and range, ATR, time of day and weekday, upcoming news, last week's open/close.
  3. My decisions are stored privately (my account / browser) with an export.
  4. Learning: find what separates my takes from my skips (start with a simple, readable model, e.g. a small
     decision tree, so the rules can be shown in plain words), then a "judgement score" the bot uses to filter setups.
  5. Proof: train on the weeks I taught, test on years I did not, with the full metric table. Retrain as I teach more.
  - Target: about 50+ decisions to start, including sideways weeks (like 11 Jan 2026).

- **DECIDED 2026-12-22: the teach-an-agent feature is a PAID feature for all traders.** ChartLab itself stays free
  for everyone. Consequences for the build:
  - Real user accounts (not just a private route for me) + a paid tier. Payment provider to pick (Stripe, or a
    merchant-of-record like Paddle / Lemon Squeezy that handles VAT and payouts) - check what works from my country.
  - The agent runs on our server only; the Claude API key never goes to the browser. The paid check happens on the server.
  - Each trader teaches their own agent: their own marks, playbook and snapshots, kept private per account.
  - Every agent call costs us money, so the price must cover usage: monthly subscription with an allowance of
    agent-judged setups, plus usage tracking per user and a hard cap so no one can run up a bill.
  - Teach mode must work on any trader's setups, not only ICY revised: the trader can mark their own trades on
    the chart and the agent learns from those. My bots stay a separate private/paid extra.
  - Build it for me first (I am the first teacher), then open it to paying users once the proof step works.

- **DECIDED 2026-12-22: the judgement bot is a Claude agent I teach live in ChartLab.** Build order:
  1. Make my bots private (above) - teach mode lives in the private area.
  2. Teach mode: the agent runs the replay and stops at every candidate setup (a looser finder than ICY revised,
     so my trades are not missed). It states its call ("buy here, stop X, target Y, because..."), the chart does not
     move on until I click Correct / Wrong-skip / Wrong-different entry or stop, with a short reason. I can add
     trades it missed and close trades myself. Every mark is saved with a chart snapshot (picture + numbers).
  3. Playbook: the agent "learns" through a plain-language playbook of my corrections plus saved chart examples,
     read before every call. After a correction it proposes a new/changed rule; I approve it. I can edit it.
  4. Fix the bot: Claude studies every bot-vs-me disagreement, finds the pattern, checks rule changes with me on a
     chart picture, then runs 7 years with the full metric table.
  5. Proof: after ~50+ marks the agent calls untaught weeks blind; measure agreement with me and the metric table.
  - Known costs: agent-judging 7 years = thousands of Claude calls (fine for testing, costs money). Live, the likely
    end state is the agent discovers the rules and we turn them back into a normal bot.

## Bot state (end of 2026-12-22, uncommitted in bots/, engine/, contract/)

ICY revised defaults now: setup finished once the move runs 2R (needs a new 1H touch); only the first retest of the
5m EMA50 counts; stop set once at the previous swing, 1-4 ATR away; no orders from Thursday 23:00 (no Friday trades);
1H-setup exit = 10R target, stop to break-even at 2R, exit on a 15m close back across the 15m EMA20; 4H setup target =
last week's open/close or 10R; no sideways rule.
7 years: 829 trades, 25.6% win, +153.4R, PF 1.26, max DD -28.6R, worst streak 12, 0.185 R/trade, w/o top 10 +50R,
7/7 years profitable. Jan 2026 weeks: -0.1, +5.4, -3, +15.3, +4.1, -2 (my: +4, +2, -1, +16, ?, +5).
Engine: moveStop() for bots, trades keep their original stop, position.tag passed to bots.
Options tested and left off: fresh-4H-cross setup (cross4Bars), 4H decides without the 1H (h4Arm), 4H trades on the
15m exit (exitAll), fixed 5-8R on 4H setups, "any part of candle away" (awayMode 1: better Jan, worse 7 years).

Still open from my trades:
- Week of 4 Jan: my second buy (off the 4H EMA50 on 8 Jan, 10R) is missed - the bot is still in the 5 Jan trade
  (held to Friday) and the 1H had turned down. My first trade there took ~5R near the top.
- Sideways rule: to be designed on the 1H; evenings are mostly where the chop is.
- Not deployed: the website still runs the earlier version. Commit + deploy after the bots are private.
