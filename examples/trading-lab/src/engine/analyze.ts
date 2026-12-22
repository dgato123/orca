import type { Candle, Dir } from './candles.ts'
import type { Hit } from './patterns.ts'
import { STRATEGIES } from './strategies.ts'
import { buildContext, clusterLevels, type Context, type Zone } from './structure.ts'

/** Same window everywhere, so replay, chart and backtest reach identical conclusions. */
export const WINDOW = 300
export const WARMUP = 60
/** Candles a prediction has to reach a target or its stop. */
export const HORIZON = 30

export type Plan = {
  dir: Dir
  entry: number
  zone: [number, number]
  stop: number
  targets: [number, number, number]
}
export type Signal = { id: string; name: string; plan: Plan } & Hit
export type Evaluation = {
  context: Context
  signals: Signal[]
  /** Net agreement between strategies, -100 to 100. Not a probability. */
  score: number
  dir: Dir | 0
  plan: Plan | null
}
export type ScenarioPoint = { bars: number; p: number; label?: string }
export type Point = { t: number; p: number }
export type Analysis = {
  tf: number
  time: number
  price: number
  atr: number
  score: number
  dir: Dir | 0
  strategyIds: string[]
  minConfluence: number
  signals: (Omit<Signal, 'shape'> & { shape?: Point[] })[]
  plan: Plan | null
  primary: ScenarioPoint[]
  alternative: ScenarioPoint[]
  supports: { p: number; touches: number; t: number }[]
  resistances: { p: number; touches: number; t: number }[]
  liquidity: { p: number; t: number; side: 'acima' | 'abaixo'; height: number }[]
  zones: (Omit<Zone, 'i'> & { t: number })[]
  trendlines: [Point, Point][]
}

export function makePlan(x: Context, dir: Dir): Plan {
  const entry = x.close[x.n]
  const swing = (dir === 1 ? x.lows : x.highs).findLast((s) => dir * (entry - s.p) > 0)
  const structural = swing ? dir * (entry - swing.p) + 0.25 * x.a : 1.5 * x.a
  const risk = Math.max(x.a, Math.min(3 * x.a, structural))
  const at = (r: number): number => entry + dir * r * risk
  return {
    dir,
    entry,
    zone: [entry - 0.25 * x.a, entry + 0.25 * x.a],
    stop: at(-1),
    targets: [at(1), at(2), at(3)]
  }
}

/** `window` must end at the candle being analysed: the engine sees nothing after it. */
export function evaluate(window: Candle[], ids: string[], minConfluence: number): Evaluation {
  const context = buildContext(window)
  const signals: Signal[] = []
  for (const s of STRATEGIES) {
    const hit = ids.includes(s.id) ? s.run(context) : null
    if (hit) {
      signals.push({ id: s.id, name: s.name, ...hit, plan: makePlan(context, hit.dir) })
    }
  }
  const total = signals.reduce((sum, s) => sum + s.strength, 0)
  const net = signals.reduce((sum, s) => sum + s.dir * s.strength, 0)
  const score = total ? Math.round((100 * net) / total) : 0
  const side: Dir = net > 0 ? 1 : -1
  const agreeing = signals.filter((s) => s.dir === side).length
  const dir = Math.abs(score) >= 40 && agreeing >= Math.min(minConfluence, ids.length) ? side : 0
  return { context, signals, score, dir, plan: dir ? makePlan(context, dir) : null }
}

/** Candles the price would plausibly take to travel `distance`, at a third of the ATR per candle. */
const travel = (distance: number, a: number): number =>
  Math.max(3, Math.round(Math.abs(distance) / (0.35 * a)))

function path(start: number, a: number, steps: [number, string?][]): ScenarioPoint[] {
  const out: ScenarioPoint[] = [{ bars: 0, p: start }]
  for (const [p, label] of steps) {
    const last = out.at(-1)!
    out.push({ bars: last.bars + travel(p - last.p, a), p, label })
  }
  const squeeze = Math.min(1, HORIZON / out.at(-1)!.bars)
  return out.map((s) => ({ ...s, bars: s.bars * squeeze }))
}

export function analyze(
  candles: Candle[],
  tf: number,
  strategyIds: string[],
  minConfluence: number
): Analysis {
  const window = candles.slice(-WINDOW)
  const { context: x, signals, score, dir, plan } = evaluate(window, strategyIds, minConfluence)
  const price = x.close[x.n]
  const t = (i: number): number => window[i].time
  const levels = x.levels.map((l) => ({ p: l.p, touches: l.touches, t: t(l.first) }))
  const nearest = (side: typeof levels): typeof levels => {
    const strong = side.filter((l) => l.touches >= 2)
    return (strong.length ? strong : side)
      .toSorted((p, q) => Math.abs(p.p - price) - Math.abs(q.p - price))
      .slice(0, 3)
  }
  const supports = nearest(levels.filter((l) => l.p < price))
  const resistances = nearest(levels.filter((l) => l.p >= price))

  let primary: ScenarioPoint[]
  let alternative: ScenarioPoint[]
  if (plan) {
    const { entry, stop, targets } = plan
    const risk = Math.abs(entry - stop)
    primary = path(entry, x.a, [
      [entry - dir * 0.4 * risk, 'Pullback'],
      [targets[0] + dir * 0.2 * risk, 'Rompimento'],
      [targets[0] - dir * 0.3 * risk, 'Reteste'],
      [targets[1]],
      [targets[1] - dir * 0.4 * risk],
      [targets[2], 'Alvo final']
    ])
    alternative = path(entry, x.a, [
      [entry + dir * 0.5 * risk, 'Falha'],
      [stop - dir * 0.2 * risk, 'Reversão'],
      [stop + dir * 0.3 * risk],
      [stop - dir * 1.2 * risk, 'Continuação contrária']
    ])
  } else {
    const top = Math.min(resistances[0]?.p ?? Infinity, price + 3 * x.a)
    const bottom = Math.max(supports[0]?.p ?? -Infinity, price - 3 * x.a)
    const side = score >= 0 ? 1 : -1
    const [near, far] = side === 1 ? [top, bottom] : [bottom, top]
    primary = path(price, x.a, [
      [near, 'Teste do extremo'],
      [far, 'Lateralização'],
      [(near + far) / 2]
    ])
    alternative = path(price, x.a, [
      [near + side * 0.8 * x.a, 'Rompimento'],
      [near, 'Pullback'],
      [near + side * 3 * x.a]
    ])
  }

  const pools = (high: boolean): Analysis['liquidity'] => {
    const lastTouch = (p: number): boolean =>
      x.c.slice(-3).every((c) => (high ? c.close < p : c.close > p))
    return clusterLevels(high ? x.highs : x.lows, 0.25 * x.a)
      .filter((l) => l.touches >= 2 && lastTouch(l.p))
      .toSorted((a, b) => Math.abs(a.p - price) - Math.abs(b.p - price))
      .slice(0, 1)
      .map((l) => ({
        p: l.p,
        t: t(l.first),
        side: high ? ('acima' as const) : ('abaixo' as const),
        height: (high ? 1 : -1) * 0.5 * x.a
      }))
  }
  const line = (points: typeof x.swings): [Point, Point][] => {
    const [a, b] = points.slice(-2)
    return b
      ? [
          [
            { t: t(a.i), p: a.p },
            { t: t(b.i), p: b.p }
          ]
        ]
      : []
  }

  return {
    tf,
    time: t(x.n),
    price,
    atr: x.a,
    score,
    dir,
    strategyIds,
    minConfluence,
    signals: signals.map((s) => ({ ...s, shape: s.shape?.map(({ i, p }) => ({ t: t(i), p })) })),
    plan,
    primary,
    alternative,
    supports,
    resistances,
    liquidity: [...pools(true), ...pools(false)],
    zones: x.zones.slice(-3).map(({ i, ...z }) => ({ ...z, t: t(i) })),
    trendlines: [...line(x.highs), ...line(x.lows)]
  }
}
