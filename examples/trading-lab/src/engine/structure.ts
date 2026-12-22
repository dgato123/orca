import type { Candle, Dir } from './candles.ts'
import {
  adx,
  atr,
  bollinger,
  ema,
  macdHistogram,
  rsi,
  sma,
  stochastic,
  vwap
} from './indicators.ts'

export type Swing = { i: number; p: number; high: boolean }
export type Level = { p: number; touches: number; first: number }
export type Zone = { kind: 'FVG' | 'Order Block'; dir: Dir; lo: number; hi: number; i: number }

/** A swing needs `k` later candles to be confirmed, so recent extremes are never treated as known. */
function findSwings(c: Candle[], k = 3): Swing[] {
  const out: Swing[] = []
  for (let i = k; i < c.length - k; i++) {
    let high = true
    let low = true
    for (let j = 1; j <= k; j++) {
      high &&= c[i].high > c[i - j].high && c[i].high >= c[i + j].high
      low &&= c[i].low < c[i - j].low && c[i].low <= c[i + j].low
    }
    if (high) {
      out.push({ i, p: c[i].high, high: true })
    }
    if (low) {
      out.push({ i, p: c[i].low, high: false })
    }
  }
  return out
}

/** Clusters swing prices lying within `tolerance` of each other. */
export function clusterLevels(swings: Swing[], tolerance: number): Level[] {
  const out: Level[] = []
  for (const s of swings.toSorted((a, b) => a.p - b.p)) {
    const last = out.at(-1)
    if (last && s.p - last.p <= tolerance) {
      last.p = (last.p * last.touches + s.p) / (last.touches + 1)
      last.touches++
      last.first = Math.min(last.first, s.i)
    } else {
      out.push({ p: s.p, touches: 1, first: s.i })
    }
  }
  return out
}

/** Fair value gaps and order blocks the price has not yet closed through. */
function findZones(c: Candle[], a: number): Zone[] {
  const n = c.length - 1
  const out: Zone[] = []
  const add = (zone: Zone, from: number): void => {
    for (let j = from; j <= n; j++) {
      if (zone.dir === 1 ? c[j].close < zone.lo : c[j].close > zone.hi) {
        return
      }
    }
    out.push(zone)
  }
  for (let j = Math.max(1, n - 60); j <= n - 1; j++) {
    if (c[j + 1].low - c[j - 1].high > 0.3 * a) {
      add({ kind: 'FVG', dir: 1, lo: c[j - 1].high, hi: c[j + 1].low, i: j }, j + 2)
    }
    if (c[j - 1].low - c[j + 1].high > 0.3 * a) {
      add({ kind: 'FVG', dir: -1, lo: c[j + 1].high, hi: c[j - 1].low, i: j }, j + 2)
    }
    if (j + 3 <= n) {
      const { open, high, low, close } = c[j]
      if (close < open && c[j + 3].close - high > 1.5 * a) {
        add({ kind: 'Order Block', dir: 1, lo: low, hi: high, i: j }, j + 4)
      }
      if (close > open && low - c[j + 3].close > 1.5 * a) {
        add({ kind: 'Order Block', dir: -1, lo: low, hi: high, i: j }, j + 4)
      }
    }
  }
  return out
}

/** Everything the strategies may look at. The last element of `c` is "now". */
export function buildContext(c: Candle[]) {
  const n = c.length - 1
  const close = c.map((x) => x.close)
  const range = atr(c)
  const a = range[n] || close[n] * 0.001
  const swings = findSwings(c)
  return {
    c,
    n,
    close,
    a,
    ema20: ema(close, 20),
    ema50: ema(close, 50),
    sma200: sma(close, 200),
    rsi: rsi(close),
    macd: macdHistogram(close),
    adx: adx(c),
    bands: bollinger(close),
    stoch: stochastic(c),
    vwap: vwap(c),
    volumeAverage: sma(
      c.map((x) => x.volume),
      20
    ),
    swings,
    highs: swings.filter((s) => s.high),
    lows: swings.filter((s) => !s.high),
    levels: clusterLevels(swings, 0.5 * a),
    zones: findZones(c, a)
  }
}
export type Context = ReturnType<typeof buildContext>
