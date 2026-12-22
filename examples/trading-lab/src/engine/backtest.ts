import type { Candle, Dir } from './candles.ts'
import { evaluate, HORIZON, WARMUP, WINDOW, type Plan } from './analyze.ts'

export type Trade = { dir: Dir; entryTime: number; exitTime: number; r: number }
export type Metrics = {
  trades: number
  winRate: number
  totalR: number
  expectancy: number
  /** null when there were no losses to divide by. */
  profitFactor: number | null
  maxDrawdown: number
}
export type BacktestOptions = { minConfluence: number; target: 1 | 2 | 3; costPercent: number }
export type BacktestResult = {
  options: BacktestOptions
  from: number
  to: number
  candles: number
  combined: { trades: Trade[]; metrics: Metrics }
  byStrategy: { id: string; metrics: Metrics }[]
}

/** shortcut: the most recent candles only, move to a Web Worker before raising it. */
export const MAX_CANDLES = 5000

export function measure(trades: Trade[]): Metrics {
  let equity = 0
  let peak = 0
  let maxDrawdown = 0
  let won = 0
  let lost = 0
  for (const { r } of trades) {
    equity += r
    peak = Math.max(peak, equity)
    maxDrawdown = Math.max(maxDrawdown, peak - equity)
    won += Math.max(r, 0)
    lost += Math.max(-r, 0)
  }
  const n = trades.length
  return {
    trades: n,
    winRate: n ? trades.filter((t) => t.r > 0).length / n : 0,
    totalR: equity,
    expectancy: n ? equity / n : 0,
    profitFactor: lost ? won / lost : null,
    maxDrawdown
  }
}

class Account {
  trades: Trade[] = []
  pending: Plan | null = null
  private open: { plan: Plan; fill: number; time: number; bars: number } | null = null
  private readonly target: number
  private readonly cost: number

  constructor(options: BacktestOptions) {
    this.target = options.target - 1
    this.cost = options.costPercent / 100
  }

  get idle(): boolean {
    return !this.open && !this.pending
  }

  close(price: number, time: number): void {
    const { plan, fill, time: entryTime } = this.open!
    const risk = Math.abs(plan.entry - plan.stop)
    const r = (plan.dir * (price - fill) - this.cost * (fill + price)) / risk
    this.trades.push({ dir: plan.dir, entryTime, exitTime: time, r })
    this.open = null
  }

  step(c: Candle): void {
    if (this.pending) {
      const plan = this.pending
      this.pending = null
      // A gap past the stop or the target invalidates the setup.
      const valid =
        plan.dir * (c.open - plan.stop) > 0 && plan.dir * (plan.targets[this.target] - c.open) > 0
      this.open = valid ? { plan, fill: c.open, time: c.time, bars: 0 } : null
    }
    if (!this.open) {
      return
    }
    const { plan } = this.open
    const target = plan.targets[this.target]
    this.open.bars++
    if (plan.dir * (c.open - plan.stop) <= 0) {
      this.close(c.open, c.time)
    } else if (plan.dir === 1 ? c.low <= plan.stop : c.high >= plan.stop) {
      this.close(plan.stop, c.time) // stop first when one candle touches both
    } else if (plan.dir === 1 ? c.high >= target : c.low <= target) {
      this.close(target, c.time)
    } else if (this.open.bars >= HORIZON) {
      this.close(c.close, c.time)
    }
  }

  finish(c: Candle): void {
    if (this.open) {
      this.close(c.close, c.time)
    }
  }
}

/** Decides on each close and fills at the next open. Resolves null when `signal` aborts. */
export async function runBacktest(
  all: Candle[],
  ids: string[],
  options: BacktestOptions,
  onProgress: (fraction: number) => void,
  signal: AbortSignal
): Promise<BacktestResult | null> {
  const candles = all.slice(-MAX_CANDLES)
  if (candles.length <= WARMUP) {
    throw new Error(`O backtest precisa de mais de ${WARMUP} candles.`)
  }
  const combined = new Account(options)
  const single = new Map(ids.map((id) => [id, new Account(options)]))
  const accounts = [combined, ...single.values()]
  for (let i = WARMUP; i < candles.length; i++) {
    for (const account of accounts) {
      account.step(candles[i])
    }
    if (i < candles.length - 1 && accounts.some((a) => a.idle)) {
      const window = candles.slice(Math.max(0, i + 1 - WINDOW), i + 1)
      const { signals, plan } = evaluate(window, ids, options.minConfluence)
      if (combined.idle) {
        combined.pending = plan
      }
      for (const s of signals) {
        const account = single.get(s.id)!
        if (account.idle) {
          account.pending = s.plan
        }
      }
    }
    if (i % 100 === 0) {
      await new Promise((resolve) => {
        setTimeout(resolve)
      })
      if (signal.aborted) {
        return null
      }
      onProgress(i / candles.length)
    }
  }
  for (const account of accounts) {
    account.finish(candles.at(-1)!)
  }
  return {
    options,
    from: candles[0].time,
    to: candles.at(-1)!.time,
    candles: candles.length,
    combined: { trades: combined.trades, metrics: measure(combined.trades) },
    byStrategy: [...single].map(([id, a]) => ({ id, metrics: measure(a.trades) }))
  }
}
