import { useEffect, useMemo, useState } from 'react'
import type { Dataset } from '../db.ts'
import type { Candle } from '../engine/candles.ts'
import { MARKETS, mergeCandles, parseHistory, parseStream, type Tick } from '../engine/kraken.ts'

export type LiveStatus = 'conectando' | 'ao vivo' | 'sem conexão'

const RETRY_MS = 5000
/** The stream sends a heartbeat about every second, so a longer silence means a dead socket. */
const SILENCE_MS = 15000
/** Active markets tick many times a second; painting this often is enough. */
const PAINT_MS = 400

/** Loaded together by the import button. */
const IMPORTED = [
  { interval: 60, label: 'M1' },
  { interval: 300, label: 'M5' },
  { interval: 900, label: 'M15' },
  { interval: 3600, label: 'H1' }
]
export const FIRST_IMPORTED = 'live:BTC/USD:60'
/** Imported live charts keep their own timeframe; the plain ones follow the timeframe buttons. */
export const hasOwnTimeframe = (id: string): boolean => /^live:.+:\d+$/.test(id)

/** Candles by market and interval. */
type Feed = Record<string, Candle[]>
const keyOf = (symbol: string, interval: number): string => `${symbol}:${interval}`

async function loadHistory(intervals: number[], signal: AbortSignal): Promise<Feed> {
  const wanted = intervals.flatMap((interval) => MARKETS.map((m) => ({ ...m, interval })))
  const entries = await Promise.all(
    wanted.map(async ({ symbol, pair, interval }) => {
      const url = `https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${interval / 60}`
      const response = await fetch(url, { signal })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      return [keyOf(symbol, interval), parseHistory(await response.json())] as const
    })
  )
  return Object.fromEntries(entries)
}

/** BTC/USD and EUR/USD from Kraken's public market data. No account, no key, no orders. */
export function useLiveMarket(
  interval: number,
  all: boolean
): { assets: Dataset[]; status: LiveStatus; reload: () => void } {
  const [feed, setFeed] = useState<Feed>({})
  const [round, setRound] = useState(0)
  // A string, so switching between timeframes already loaded does not reconnect.
  const wanted = [...new Set([...(all ? IMPORTED.map((i) => i.interval) : []), interval])]
    .toSorted((a, b) => a - b)
    .join()
  const [status, setStatus] = useState<LiveStatus>('conectando')

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- Cleanup aborts pending connects and drop() closes every open socket.
  useEffect(() => {
    const intervals = wanted.split(',').map(Number)
    const abort = new AbortController()
    /** Open sockets with the time of their last message. */
    const sockets = new Map<WebSocket, number>()
    let retryAt = Infinity
    let queue: Tick[] = []

    const drop = (): void => {
      for (const ws of sockets.keys()) {
        ws.onmessage = null
        ws.onclose = null
        ws.close()
      }
      sockets.clear()
    }
    const fail = (): void => {
      drop()
      if (!abort.signal.aborted) {
        setStatus('sem conexão')
        retryAt = Date.now() + RETRY_MS
      }
    }
    /** Kraken accepts a single candle interval per market on each socket. */
    const listen = (seconds: number): void => {
      const ws = new WebSocket('wss://ws.kraken.com/v2')
      sockets.set(ws, Date.now())
      ws.onopen = () => {
        // The snapshot covers whatever traded between the history request and now.
        const params = {
          channel: 'ohlc',
          symbol: MARKETS.map((m) => m.symbol),
          interval: seconds / 60,
          snapshot: true
        }
        ws.send(JSON.stringify({ method: 'subscribe', params }))
      }
      ws.onmessage = (e) => {
        sockets.set(ws, Date.now())
        try {
          const ticks = parseStream(String(e.data))
          if (ticks.length) {
            queue.push(...ticks)
            setStatus('ao vivo')
          }
        } catch {
          fail()
        }
      }
      ws.onclose = fail
    }
    const connect = async (): Promise<void> => {
      try {
        const history = await loadHistory(intervals, abort.signal)
        if (abort.signal.aborted) {
          return
        }
        queue = []
        setFeed(history)
        intervals.forEach(listen)
      } catch {
        fail()
      }
    }
    const paint = setInterval(() => {
      if (Date.now() >= retryAt) {
        retryAt = Infinity
        void connect()
      }
      if ([...sockets.values()].some((last) => Date.now() - last > SILENCE_MS)) {
        fail()
        return
      }
      if (queue.length) {
        const ticks = queue
        queue = []
        setFeed((now) => {
          const next = { ...now }
          for (const { symbol, interval: seconds, candle } of ticks) {
            const key = keyOf(symbol, seconds)
            next[key] = mergeCandles(next[key] ?? [], [candle])
          }
          return next
        })
      }
    }, PAINT_MS)

    setStatus('conectando')
    void connect()
    return () => {
      abort.abort()
      clearInterval(paint)
      drop()
    }
  }, [wanted, round])

  const assets = useMemo(() => {
    const asset = (id: string, name: string, symbol: string, seconds: number): Dataset => ({
      id: `live:${id}`,
      name,
      kind: 'ao vivo',
      source: 'Kraken, mercado à vista',
      interval: seconds,
      candles: feed[keyOf(symbol, seconds)] ?? [],
      createdAt: 0
    })
    return [
      ...MARKETS.map(({ symbol }) => asset(symbol, symbol, symbol, interval)),
      ...(all ? MARKETS : []).flatMap(({ symbol }) =>
        IMPORTED.map((i) =>
          asset(keyOf(symbol, i.interval), `${symbol} ${i.label}`, symbol, i.interval)
        )
      )
    ]
  }, [feed, interval, all])
  return { assets, status, reload: () => setRound((n) => n + 1) }
}
