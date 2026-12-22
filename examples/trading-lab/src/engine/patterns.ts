import type { Dir } from './candles.ts'
import type { Context, Swing } from './structure.ts'

export type Hit = {
  dir: Dir
  strength: number
  reason: string
  /** Vertices of a chart pattern, as candle indexes and prices. */
  shape?: { i: number; p: number }[]
}
type Match = Omit<Hit, 'dir'> | null
export const word = (d: Dir, up: string, down: string): string => (d === 1 ? up : down)

/** Furthest price against `d` in candle `i` (low for longs, high for shorts). */
export const adverse = (x: Context, i: number, d: Dir): number =>
  d === 1 ? x.c[i].low : x.c[i].high
export const against = (x: Context, d: Dir): Swing[] => (d === 1 ? x.lows : x.highs)
export const beyond = (x: Context, d: Dir): Swing[] => (d === 1 ? x.highs : x.lows)
export function doubleExtreme(x: Context, d: Dir): Match {
  const [s1, s2] = against(x, d).slice(-2)
  if (!s2 || s2.i - s1.i < 6 || Math.abs(s1.p - s2.p) > 0.6 * x.a) {
    return null
  }
  const neck = beyond(x, d).findLast((s) => s.i > s1.i && s.i < s2.i)
  if (!neck || d * (neck.p - s2.p) < 1.5 * x.a) {
    return null
  }
  if (d * (x.close[x.n] - neck.p) <= 0 || d * (x.close[x.n - 5] - neck.p) > 0) {
    return null
  }
  return {
    strength: 0.9,
    reason: `${word(d, 'Fundo duplo', 'Topo duplo')} com rompimento da linha de pescoço`,
    shape: [s1, neck, s2, { i: x.n, p: x.close[x.n] }]
  }
}

export function headAndShoulders(x: Context, d: Dir): Match {
  const [l, h, r] = against(x, d).slice(-3)
  if (!r || d * (l.p - h.p) < 0.7 * x.a || d * (r.p - h.p) < 0.7 * x.a) {
    return null
  }
  const n1 = beyond(x, d).findLast((s) => s.i > l.i && s.i < h.i)
  const n2 = beyond(x, d).findLast((s) => s.i > h.i && s.i < r.i)
  if (!n1 || !n2 || Math.abs(l.p - r.p) > 1.5 * x.a) {
    return null
  }
  const neck = (n1.p + n2.p) / 2
  if (d * (x.close[x.n] - neck) <= 0 || d * (x.close[x.n - 5] - neck) > 0) {
    return null
  }
  return {
    strength: 1,
    reason: `${word(d, 'Ombro-cabeça-ombro invertido', 'Ombro-cabeça-ombro')} confirmado`,
    shape: [l, n1, h, n2, r, { i: x.n, p: x.close[x.n] }]
  }
}

const lineAt = (a: Swing, b: Swing, i: number): number =>
  a.p + ((b.p - a.p) * (i - a.i)) / (b.i - a.i)

export function triangle(x: Context, d: Dir): Match {
  const [h1, h2] = x.highs.slice(-2)
  const [l1, l2] = x.lows.slice(-2)
  if (!h2 || !l2 || h2.p > h1.p + 0.2 * x.a || l2.p < l1.p - 0.2 * x.a) {
    return null
  }
  const start = Math.max(h1.i, l1.i)
  const end = Math.max(h2.i, l2.i)
  const height = (i: number): number => lineAt(h1, h2, i) - lineAt(l1, l2, i)
  if (height(end) <= 0 || height(end) > 0.8 * height(start)) {
    return null
  }
  const [a, b] = d === 1 ? [h1, h2] : [l1, l2]
  const now = d * (x.close[x.n] - lineAt(a, b, x.n))
  const before = d * (x.close[x.n - 3] - lineAt(a, b, x.n - 3))
  if (now <= 0 || before > 0) {
    return null
  }
  return {
    strength: 0.8,
    reason: `Triângulo rompido para ${word(d, 'cima', 'baixo')}`,
    shape: [h1, h2, l2, l1, h1]
  }
}

export function flag(x: Context, d: Dir): Match {
  for (let m = 5; m <= 15; m++) {
    const from = x.n - m
    const body = x.c.slice(from, x.n)
    const hi = Math.max(...body.map((c) => c.high))
    const lo = Math.min(...body.map((c) => c.low))
    const impulse = d * (x.close[from] - x.close[from - 10])
    if (
      impulse > 4 * x.a &&
      hi - lo < 0.6 * impulse &&
      d * (x.close[x.n] - (d === 1 ? hi : lo)) > 0
    ) {
      return {
        strength: 0.8,
        reason: `Bandeira de ${word(d, 'alta', 'baixa')} após impulso`,
        shape: [
          { i: from - 10, p: x.close[from - 10] },
          { i: from, p: d === 1 ? hi : lo },
          { i: x.n, p: d === 1 ? hi : lo },
          { i: x.n, p: d === 1 ? lo : hi },
          { i: from, p: d === 1 ? lo : hi }
        ]
      }
    }
  }
  return null
}

export function candlePattern(x: Context, d: Dir): Match {
  const [a, b, c] = x.c.slice(-3)
  const body = Math.abs(c.close - c.open)
  const extended = d * (x.close[x.n - 1] - x.close[x.n - 5]) < -x.a
  if (!extended) {
    return null
  }
  if (
    d * (b.close - b.open) < 0 &&
    d * (c.close - b.open) > 0 &&
    d * (c.open - b.close) <= 0.05 * x.a &&
    body > 0.5 * x.a
  ) {
    return { strength: 0.8, reason: `Engolfo de ${word(d, 'alta', 'baixa')}` }
  }
  const tail = Math.abs(
    (d === 1 ? Math.min(c.open, c.close) : Math.max(c.open, c.close)) - adverse(x, x.n, d)
  )
  const nose = c.high - c.low - body - tail
  if (tail > 2 * body && tail > 0.6 * x.a && nose < 0.35 * tail) {
    return { strength: 0.6, reason: word(d, 'Martelo', 'Estrela cadente') }
  }
  if (
    d * (a.close - a.open) < -0.6 * x.a &&
    Math.abs(b.close - b.open) < 0.3 * x.a &&
    d * (c.close - (a.open + a.close) / 2) > 0
  ) {
    return { strength: 0.8, reason: word(d, 'Estrela da manhã', 'Estrela da noite') }
  }
  return null
}
