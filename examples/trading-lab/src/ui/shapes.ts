import { HORIZON, type Analysis, type ScenarioPoint } from '../engine/analyze.ts'
import { COLORS, formatPrice } from './format.ts'

/** A chart position: a time, plus `bars` candles of the shape's own timeframe. */
export type Pt = { t: number; p: number; bars?: number }
export type Shape = {
  kind: 'line' | 'level' | 'rect' | 'path' | 'projection'
  pts: Pt[]
  color: string
  /** Fill opacity for rectangles and closed paths. */
  fill?: number
  dashed?: boolean
  width?: number
  arrow?: boolean
  label?: string
  labels?: (string | undefined)[]
  /** Timeframe that `bars` counts in. */
  tf?: number
  /** Keep this shape inside the automatic price scale. */
  fit?: boolean
}

export type Tool = 'cursor' | 'trend' | 'level' | 'rect' | 'fib' | 'position' | 'erase'
export type Drawing = {
  id: string
  tool: Exclude<Tool, 'cursor' | 'erase'>
  tf: number
  a: Pt
  b: Pt
}

function planShapes(
  t: number,
  tf: number,
  entry: number,
  zone: [number, number],
  stop: number,
  targets: number[]
): Shape[] {
  const box = (p1: number, p2: number, color: string, fill: number, label?: string): Shape => ({
    kind: 'rect',
    pts: [
      { t, p: p1 },
      { t, bars: HORIZON, p: p2 }
    ],
    color,
    fill,
    label,
    tf,
    fit: true
  })
  const line = (p: number, color: string, label: string): Shape => ({
    kind: 'line',
    pts: [
      { t, p },
      { t, bars: HORIZON, p }
    ],
    color,
    label: `${label} ${formatPrice(p)}`,
    tf
  })
  return [
    box(entry, targets.at(-1)!, COLORS.up, 0.12),
    box(entry, stop, COLORS.down, 0.12),
    box(zone[0], zone[1], COLORS.primary, 0.18),
    line(entry, COLORS.primary, 'Entrada hipotética'),
    line(stop, COLORS.down, 'Stop hipotético'),
    ...targets.map((p, i) => line(p, COLORS.up, `TP${i + 1}`))
  ]
}

export function drawingShapes(d: Drawing): Shape[] {
  const { a, b, tf } = d
  switch (d.tool) {
    case 'trend':
      return [{ kind: 'line', pts: [a, b], color: COLORS.primary, width: 2 }]
    case 'level':
      return [
        { kind: 'level', pts: [a], color: COLORS.primary, width: 1.5, label: formatPrice(a.p) }
      ]
    case 'rect':
      return [{ kind: 'rect', pts: [a, b], color: COLORS.zone, fill: 0.15 }]
    case 'fib':
      return [
        { kind: 'line', pts: [a, b], color: COLORS.neutral, dashed: true },
        ...[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r): Shape => {
          const p = b.p + (a.p - b.p) * r
          return {
            kind: 'line',
            pts: [
              { t: a.t, p },
              { t: b.t, p }
            ],
            color: COLORS.zone,
            label: `${(r * 100).toFixed(1)}% ${formatPrice(p)}`
          }
        })
      ]
    case 'position': {
      const risk = a.p - b.p
      const targets = [1, 2, 3].map((r) => a.p + r * risk)
      const half = Math.abs(risk) * 0.05
      return planShapes(a.t, tf, a.p, [a.p - half, a.p + half], b.p, targets)
    }
  }
}

export function analysisShapes(a: Analysis): Shape[] {
  const { tf, time: t } = a
  const end = { t, bars: HORIZON }
  return [
    ...a.zones.map((z): Shape => ({
      kind: 'rect',
      pts: [
        { t: z.t, p: z.lo },
        { t, bars: 8, p: z.hi }
      ],
      color: COLORS.zone,
      fill: 0.13,
      label: `${z.kind} ${z.dir === 1 ? '↑' : '↓'}`,
      tf
    })),
    ...a.liquidity.map((l): Shape => ({
      kind: 'rect',
      pts: [
        { t: l.t, p: l.p },
        { ...end, p: l.p + l.height }
      ],
      color: COLORS.liquidity,
      fill: 0.13,
      label: `Liquidez ${l.side}`,
      tf
    })),
    ...a.supports.map((l): Shape => ({
      kind: 'level',
      pts: [{ t: l.t, p: l.p }],
      color: COLORS.up,
      label: `Suporte ×${l.touches}`
    })),
    ...a.resistances.map((l): Shape => ({
      kind: 'level',
      pts: [{ t: l.t, p: l.p }],
      color: COLORS.down,
      label: `Resistência ×${l.touches}`
    })),
    ...a.trendlines.map((pts): Shape => ({ kind: 'line', pts, color: COLORS.neutral, width: 1.5 })),
    ...a.signals.flatMap((s): Shape[] =>
      s.shape
        ? [
            {
              kind: 'path',
              pts: s.shape,
              color: COLORS.liquidity,
              width: 1.5,
              labels: [s.name]
            }
          ]
        : []
    )
  ]
}

export function predictionShapes(a: Analysis): Shape[] {
  const { tf, time: t } = a
  const scenario = (points: ScenarioPoint[], color: string, dashed: boolean): Shape => ({
    kind: 'path',
    pts: points.map(({ bars, p }) => ({ t, bars, p })),
    labels: points.map((x) => x.label),
    color,
    dashed,
    width: 2.5,
    arrow: true,
    tf,
    fit: true
  })
  return [
    { kind: 'projection', pts: [{ t, p: a.price }], color: COLORS.neutral, tf },
    ...(a.plan ? planShapes(t, tf, a.plan.entry, a.plan.zone, a.plan.stop, a.plan.targets) : []),
    scenario(a.alternative, COLORS.alternative, true),
    scenario(a.primary, COLORS.primary, false)
  ]
}
