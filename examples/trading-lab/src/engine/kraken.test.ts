import assert from 'node:assert/strict'
import { test } from 'vitest'
import { mergeCandles, parseHistory, parseStream } from './kraken.ts'

const tick =
  '{"channel":"ohlc","type":"update","data":[{"symbol":"EUR/USD","open":1.07016,"high":1.07024,"low":1.06997,"close":1.06999,"trades":276,"volume":189446.62,"vwap":1.07009,"interval_begin":"2026-12-23T00:15:00.000000000Z","interval":15}]}'

test('stream ticks continue the history and replace the forming candle', () => {
  const history = parseHistory({
    error: [],
    result: {
      ZEURZUSD: [
        [1797984000, '1.0690', '1.0705', '1.0689', '1.0701', '1.0700', '5.5', 9],
        [1797984900, '1.07016', '1.07024', '1.06997', '1.06997', '1.07009', '7.5', 3]
      ],
      last: 1797984000
    }
  })
  const [update] = parseStream(tick)
  assert.deepEqual([update.symbol, update.interval], ['EUR/USD', 900])
  const merged = mergeCandles(history, [update.candle])
  assert.deepEqual(
    merged.map((c) => [c.time, c.close, c.volume]),
    [
      [1797984000, 1.0701, 5.5],
      [1797984900, 1.06999, 189446.62]
    ]
  )
})

test('errors, heartbeats and broken prices never become candles', () => {
  assert.throws(() => parseHistory({ error: ['EGeneral:Too many requests'] }), /Too many/)
  assert.throws(() => parseHistory('x'), /inesperada/)
  assert.deepEqual(parseStream('{"channel":"heartbeat"}'), [])
  assert.throws(() => parseStream('{"error":"Already subscribed","success":false}'), /Already/)
  assert.deepEqual(parseStream(tick.replace('"low":1.06997', '"low":null')), [])
})
