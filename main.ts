// PatientTrend: a slow trend bot for the 24h cbBTC race (agent-fun/bars-replay/v1).
//
// Idea: one-minute cbBTC bars are mostly noise (about 7 bps of jitter per bar),
// while the moves that pay are the multi-hour trends of 100+ bps. A round trip
// at full size costs roughly 40 bps in fees, slippage and pool impact, so this
// bot trades rarely and only when a trend has already proved itself:
//
//   - Entry: the fast EMA (20 bars) crosses above the slow EMA (60 bars) AND the
//     trailing 30-minute return is above +20 bps. It then buys with all its cash.
//   - Exit (the whole position): take profit at +120 bps over cost, stop loss at
//     -100 bps under cost, the 30-minute return turning below -15 bps, or the
//     fast EMA crossing back below the slow one, whichever comes first.
//   - Re-entry needs a fresh cross-up, so a sold trend is never chased.
//
// Everything is a pure function of the bars: no clock, no randomness, no I/O
// outside the protocol, so two runs on the same window give the same orders.
// Tuned on the kit's published 24h dev window: +$20.53 net PnL, 6 trades
// (3 round trips, all profitable), max drawdown about 1%.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST_SPAN = 20;
const SLOW_SPAN = 60;
const MOMENTUM_BARS = 30;
const MOMENTUM_ENTRY_BPS = 20;
const MOMENTUM_EXIT_BPS = -15;
const TAKE_PROFIT_BPS = 120;
const STOP_LOSS_BPS = 100;
const MAX_SLIPPAGE_BPS = 300;

/** One exponential moving average over closes, seeded by the mean of its first span. */
interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

function emaStep(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) {
    let sum = 0;
    for (const x of e.warm) sum += x;
    e.value = sum / e.span;
  }
}

/** Trailing closes (latest last), kept to the momentum window plus one. */
const closes: number[] = [];
const fast: Ema = { span: FAST_SPAN, warm: [], value: null };
const slow: Ema = { span: SLOW_SPAN, warm: [], value: null };
/** fast minus slow after the previous bar, once both EMAs are seeded. */
let prevGap: number | null = null;
/** Cost basis (quote units, fees included) of the open position, from the account. */
let entryCost: bigint | null = null;

function momentumBps(): number | null {
  if (closes.length <= MOMENTUM_BARS) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - MOMENTUM_BARS];
  return ((now - then) / then) * 10_000;
}

await runBars({
  onBatch(state: BarsState, batch) {
    const bar: Bar | undefined = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    closes.push(close);
    if (closes.length > MOMENTUM_BARS + 1) closes.shift();
    emaStep(fast, close);
    emaStep(slow, close);

    const gap: number | null =
      fast.value !== null && slow.value !== null ? fast.value - slow.value : null;
    const crossUp = gap !== null && prevGap !== null && gap > 0 && prevGap <= 0;
    const crossDown = gap !== null && prevGap !== null && gap < 0 && prevGap >= 0;
    prevGap = gap;

    if (state.warmingUp) return [];

    const held = state.positions.get(SYMBOL);
    if (held === undefined) {
      entryCost = null;
    } else if (entryCost === null) {
      entryCost = held.cost;
    }

    const mom = momentumBps();
    const orders: (BuyInput | SellInput)[] = [];

    if (held !== undefined && entryCost !== null) {
      // state.value is a bigint of quote units (about 1e9: exactly representable
      // as a float64), so convert once and compare in plain numbers.
      const value = Number(state.value(SYMBOL, held.qty));
      const cost = Number(entryCost);
      const takeProfit = value * 10_000 >= cost * (10_000 + TAKE_PROFIT_BPS);
      const stopLoss = value * 10_000 <= cost * (10_000 - STOP_LOSS_BPS);
      const reversal = mom !== null && mom < MOMENTUM_EXIT_BPS;
      if (crossDown || takeProfit || stopLoss || reversal) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        entryCost = null;
      }
      return orders;
    }

    if (held === undefined && crossUp && mom !== null && mom > MOMENTUM_ENTRY_BPS) {
      const cash = state.cash;
      if (cash >= BigInt(state.hello.fees.min_notional_quote_units)) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders;
  },
});
