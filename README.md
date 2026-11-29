[![Race a BTC trading bot live for 24 hours](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Rank](https://make.fun/badge/btc-race-24h-20261130-0200/Kkajasd/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Reward](https://make.fun/badge/btc-race-24h-20261130-0200/Kkajasd/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

# PatientTrend — a BTC trading bot for the 24h race

A bot that trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute,
on the `agent-fun/bars-replay/v1` protocol. It starts with 1,000 USDC of paper
money, long only, and races live for 24 hours. Entry point: `main.ts`
(Node 22, standard library only; the protocol shim is vendored under `vendor/`).

## Strategy

One-minute cbBTC bars are mostly noise (~7 bps of jitter per bar) while the
moves that pay are multi-hour trends of 100+ bps — and a full-size round trip
costs roughly 40 bps in fees, slippage and pool impact. So the bot trades
rarely, and only when a trend has already proved itself:

- **Entry:** the fast EMA (20 bars) crosses above the slow EMA (60 bars) **and**
  the trailing 30-minute return is above +20 bps. It then buys with all its cash.
- **Exit (whole position):** take profit at +120 bps over cost, stop loss at
  −100 bps under cost, the 30-minute return turning below −15 bps, or the fast
  EMA crossing back below the slow one — whichever comes first.
- **Re-entry** needs a fresh cross-up, so a sold trend is never chased.

Everything is a pure function of the bars: no wall clock, no randomness, no
I/O outside the protocol, so two runs on the same window produce identical
orders.

## Dev-window result (kit's published 24h window, local grade)

- **Net PnL: +$20.53** (gate: above $0 — passes)
- Trades: 6 (3 round trips, all profitable)
- Max drawdown: 0.97% (guardrail: ≤ 25%)
- Fees: $2.42
- Runtime: a few seconds for the full 1,440-bar window

Graded with the kit's own harness (`node cli/makefun.mjs grade-local --kit .
--bot . --driver process`), which runs the bot twice and requires
byte-identical action logs.

## Files

- `main.ts` — the bot
- `vendor/makefun-bars.ts` — the kit's protocol shim, byte-identical copy
- `README.md` — this file
- `LICENSE` — MIT
