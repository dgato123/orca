import type { Candle } from './candles.ts'

/** Public spot markets: display symbol and the pair name used by the history endpoint. */
export const MARKETS = [
  { symbol: 'BTC/USD', pair: 'XBTUSD' },
  { symbol: 'EUR/USD', pair: 'EURUSD' }
] as const

function toCandle(time: number, values: unknown[]): Candle | null {
  const [open, high, low, close, volume] = values.map(Number)
  const valid =
    [time, open, high, low, close].every((v) => Number.isFinite(v) && v > 0) &&
    high >= Math.max(open, close) &&
    low <= Math.min(open, close)
  return valid ? { time, open, high, low, close, volume: Math.max(volume || 0, 0) } : null
}

/** Rows are [time, open, high, low, close, vwap, volume, trades]; the last one is still forming. */
export function parseHistory(json: unknown): Candle[] {
  const body = typeof json === 'object' && json ? new Map(Object.entries(json)) : new Map()
  const errors: unknown = body.get('error')
  if (Array.isArray(errors) && errors.length) {
    throw new Error(errors.join(', '))
  }
  const rows: unknown = Object.values(body.get('result') ?? {}).find(Array.isArray)
  if (!Array.isArray(rows)) {
    throw new Error('Resposta inesperada da Kraken.')
  }
  return rows.flatMap((r) => toCandle(Number(r[0]), [r[1], r[2], r[3], r[4], r[6]]) ?? [])
}

export type Tick = { symbol: string; interval: number; candle: Candle }

/** Candles in one stream message; empty for heartbeats and acknowledgements. Throws if refused. */
export function parseStream(text: string): Tick[] {
  const message = JSON.parse(text)
  if (message?.success === false) {
    throw new Error(String(message.error))
  }
  if (message?.channel !== 'ohlc' || !Array.isArray(message.data)) {
    return []
  }
  const ticks: Tick[] = []
  for (const d of message.data) {
    const time = Date.parse(d.interval_begin) / 1000
    const candle = toCandle(time, [d.open, d.high, d.low, d.close, d.volume])
    if (candle) {
      ticks.push({ symbol: String(d.symbol), interval: Number(d.interval) * 60, candle })
    }
  }
  return ticks
}

/** Replaces candles with the same time and appends newer ones. */
export function mergeCandles(old: Candle[], incoming: Candle[]): Candle[] {
  const byTime = new Map([...old, ...incoming].map((c) => [c.time, c]))
  return [...byTime.values()].toSorted((a, b) => a.time - b.time)
}
