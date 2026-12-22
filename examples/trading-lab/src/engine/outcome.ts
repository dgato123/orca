import { lowerBound, type Candle } from './candles.ts'
import { HORIZON, type Analysis, type Plan } from './analyze.ts'

export type Outcome = 'correta' | 'incorreta' | 'neutra' | 'inconclusiva'

/** Classifies a plan against the candles that came after it; null while still undecided. */
export function classify(plan: Plan, future: Candle[], horizon: number): Outcome | null {
  for (const c of future.slice(0, horizon)) {
    const stopped = plan.dir === 1 ? c.low <= plan.stop : c.high >= plan.stop
    const reached = plan.dir === 1 ? c.high >= plan.targets[0] : c.low <= plan.targets[0]
    if (stopped && reached) {
      return 'inconclusiva' // the order inside one candle is unknown
    }
    if (stopped || reached) {
      return reached ? 'correta' : 'incorreta'
    }
  }
  return future.length >= horizon ? 'neutra' : null
}

export type Prediction = {
  id: string
  datasetId: string
  datasetName: string
  origin: string
  /** Data cutoff at prediction time: candles from here on were hidden. */
  asOf: number
  createdAt: number
  analysis: Analysis
  outcome: Outcome | null
  byStrategy: Record<string, Outcome | null>
}

/** Fills in outcomes that are still open; decided ones never change. */
export function settle(
  p: Prediction,
  candles: Candle[],
  base: number,
  cutoff: number,
  ended: boolean
): Prediction {
  const from = lowerBound(candles, p.asOf)
  const horizon = Math.round((HORIZON * p.analysis.tf) / base)
  const future = candles.slice(from, Math.min(from + horizon, lowerBound(candles, cutoff)))
  const open = ended ? ('inconclusiva' as const) : null
  const judge = (plan: Plan): Outcome | null => classify(plan, future, horizon) ?? open
  return {
    ...p,
    outcome: p.outcome ?? (p.analysis.plan ? judge(p.analysis.plan) : 'neutra'),
    byStrategy: Object.fromEntries(
      p.analysis.signals.map((s) => [s.id, p.byStrategy[s.id] ?? judge(s.plan)])
    )
  }
}

export type Tally = Record<Outcome, number> & { hitRate: number | null }

export function tally(outcomes: (Outcome | null | undefined)[]): Tally {
  const count = (o: Outcome): number => outcomes.filter((x) => x === o).length
  const correta = count('correta')
  const incorreta = count('incorreta')
  return {
    correta,
    incorreta,
    neutra: count('neutra'),
    inconclusiva: count('inconclusiva'),
    hitRate: correta + incorreta ? correta / (correta + incorreta) : null
  }
}
