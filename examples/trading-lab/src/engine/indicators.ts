import type { Candle } from './candles.ts'

export function sma(v: number[], n: number): number[] {
  const out: number[] = []
  let sum = 0
  for (let i = 0; i < v.length; i++) {
    sum += v[i] - (i >= n ? v[i - n] : 0)
    out.push(i >= n - 1 ? sum / n : Number.NaN)
  }
  return out
}

/** Exponential smoothing with factor `k`, seeded with the first value. */
function smooth(v: number[], k: number): number[] {
  const out: number[] = []
  for (let i = 0; i < v.length; i++) {
    out.push(i === 0 ? v[0] : out[i - 1] + k * (v[i] - out[i - 1]))
  }
  return out
}

export const ema = (v: number[], n: number): number[] => smooth(v, 2 / (n + 1))
const wilder = (v: number[], n: number): number[] => smooth(v, 1 / n)

export function rsi(close: number[], n = 14): number[] {
  const change = close.map((c, i) => (i ? c - close[i - 1] : 0))
  const up = wilder(
    change.map((d) => Math.max(d, 0)),
    n
  )
  const down = wilder(
    change.map((d) => Math.max(-d, 0)),
    n
  )
  return up.map((u, i) => (u + down[i] === 0 ? 50 : (100 * u) / (u + down[i])))
}

function trueRange(c: Candle[]): number[] {
  return c.map((x, i) =>
    i === 0 ? x.high - x.low : Math.max(x.high, c[i - 1].close) - Math.min(x.low, c[i - 1].close)
  )
}

export const atr = (c: Candle[], n = 14): number[] => wilder(trueRange(c), n)

export function macdHistogram(close: number[]): number[] {
  const slow = ema(close, 26)
  const line = ema(close, 12).map((f, i) => f - slow[i])
  const signal = ema(line, 9)
  return line.map((m, i) => m - signal[i])
}

export function adx(c: Candle[], n = 14): { adx: number[]; plus: number[]; minus: number[] } {
  const up = c.map((x, i) => (i ? x.high - c[i - 1].high : 0))
  const down = c.map((x, i) => (i ? c[i - 1].low - x.low : 0))
  const range = atr(c, n)
  const di = (a: number[], b: number[]): number[] =>
    wilder(
      a.map((x, i) => (x > b[i] && x > 0 ? x : 0)),
      n
    ).map((x, i) => (range[i] ? (100 * x) / range[i] : 0))
  const plus = di(up, down)
  const minus = di(down, up)
  const dx = plus.map((p, i) =>
    p + minus[i] ? (100 * Math.abs(p - minus[i])) / (p + minus[i]) : 0
  )
  return { adx: wilder(dx, n), plus, minus }
}

export function bollinger(
  close: number[],
  n = 20,
  k = 2
): { upper: number[]; lower: number[]; width: number[] } {
  const mid = sma(close, n)
  const dev = mid.map((m, i) => {
    let s = 0
    for (let j = i - n + 1; i >= n - 1 && j <= i; j++) {
      s += (close[j] - m) ** 2
    }
    return k * Math.sqrt(s / n)
  })
  return {
    upper: mid.map((m, i) => m + dev[i]),
    lower: mid.map((m, i) => m - dev[i]),
    width: mid.map((m, i) => (2 * dev[i]) / m)
  }
}

export function stochastic(c: Candle[], n = 14): { k: number[]; d: number[] } {
  const raw = c.map((x, i) => {
    const w = c.slice(Math.max(0, i - n + 1), i + 1)
    const hi = Math.max(...w.map((y) => y.high))
    const lo = Math.min(...w.map((y) => y.low))
    return hi === lo ? 50 : (100 * (x.close - lo)) / (hi - lo)
  })
  const k = sma(raw, 3)
  return { k, d: k.map((_, i) => (i < 4 ? Number.NaN : (k[i] + k[i - 1] + k[i - 2]) / 3)) }
}

/** Rolling VWAP; falls back to equal weights when the data has no volume. */
export function vwap(c: Candle[], n = 50): number[] {
  const weight = c.some((x) => x.volume > 0) ? c.map((x) => x.volume) : c.map(() => 1)
  const typical = c.map((x, i) => ((x.high + x.low + x.close) / 3) * weight[i])
  const pv = sma(typical, n)
  const v = sma(weight, n)
  return pv.map((x, i) => x / v[i])
}
