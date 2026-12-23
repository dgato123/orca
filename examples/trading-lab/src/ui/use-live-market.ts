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

type Feed = { interval: number; candles: Record<string, Candle[]> }

async function loadHistory(interval: number, signal: AbortSignal): Promise<Feed['candles']> {
  const entries = await Promise.all(
    MARKETS.map(async ({ symbol, pair }) => {
      const url = `https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${interval / 60}`
      const response = await fetch(url, { signal })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      return [symbol, parseHistory(await response.json())] as const
    })
  )
  return Object.fromEntries(entries)
}

/** BTC/USD and EUR/USD from Kraken's public market data. No account, no key, no orders. */
export function useLiveMarket(interval: number): { assets: Dataset[]; status: LiveStatus } {
  const [feed, setFeed] = useState<Feed>({ interval, candles: {} })
  const [status, setStatus] = useState<LiveStatus>('conectando')

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- Cleanup aborts pending connects and drop() closes the one open socket.
  useEffect(() => {
    const abort = new AbortController()
    let socket: WebSocket | null = null
    let retryAt = Infinity
    let lastMessage = 0
    let queue: Tick[] = []

    const drop = (): void => {
      if (socket) {
        socket.onmessage = null
        socket.onclose = null
        socket.close()
        socket = null
      }
    }
    const fail = (): void => {
      drop()
      if (!abort.signal.aborted) {
        setStatus('sem conexão')
        retryAt = Date.now() + RETRY_MS
      }
    }
    const connect = async (): Promise<void> => {
      try {
        const candles = await loadHistory(interval, abort.signal)
        if (abort.signal.aborted) {
          return
        }
        queue = []
        setFeed({ interval, candles })
        const ws = new WebSocket('wss://ws.kraken.com/v2')
        socket = ws
        lastMessage = Date.now()
        ws.onopen = () => {
          // The snapshot covers whatever traded between the history request and now.
          const params = {
            channel: 'ohlc',
            symbol: MARKETS.map((m) => m.symbol),
            interval: interval / 60,
            snapshot: true
          }
          ws.send(JSON.stringify({ method: 'subscribe', params }))
        }
        ws.onmessage = (e) => {
          lastMessage = Date.now()
          const ticks = parseStream(String(e.data)).filter((t) => t.interval === interval)
          if (ticks.length) {
            queue.push(...ticks)
            setStatus('ao vivo')
          }
        }
        ws.onclose = fail
      } catch {
        fail()
      }
    }
    const paint = setInterval(() => {
      if (Date.now() >= retryAt) {
        retryAt = Infinity
        void connect()
      }
      if (socket && Date.now() - lastMessage > SILENCE_MS) {
        fail()
        return
      }
      if (queue.length) {
        const ticks = queue
        queue = []
        setFeed((now) => ({
          interval,
          candles: Object.fromEntries(
            MARKETS.map(({ symbol }) => {
              const fresh = ticks.filter((t) => t.symbol === symbol).map((t) => t.candle)
              const old = now.candles[symbol] ?? []
              return [symbol, fresh.length ? mergeCandles(old, fresh) : old]
            })
          )
        }))
      }
    }, PAINT_MS)

    setStatus('conectando')
    void connect()
    return () => {
      abort.abort()
      clearInterval(paint)
      drop()
    }
  }, [interval])

  const assets = useMemo(
    () =>
      MARKETS.map(({ symbol }): Dataset => ({
        id: `live:${symbol}`,
        name: symbol,
        kind: 'ao vivo',
        source: 'Kraken, mercado à vista',
        interval,
        // Candles of the previous timeframe must not be shown under the new one.
        candles: (feed.interval === interval && feed.candles[symbol]) || [],
        createdAt: 0
      })),
    [feed, interval]
  )
  return { assets, status }
}
