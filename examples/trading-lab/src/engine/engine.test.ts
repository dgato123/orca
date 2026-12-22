import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze, WARMUP, type Plan } from './analyze.ts'
import { runBacktest } from './backtest.ts'
import { nextCutoff, resample, type Candle } from './candles.ts'
import { generate, SCENARIOS, type Scenario } from './generate.ts'
import { classify, settle, type Prediction } from './outcome.ts'
import { parseCandles } from './parse.ts'
import { STRATEGIES } from './strategies.ts'

const ids = STRATEGIES.map((s) => s.id)
const series = (scenario: Scenario, seed = 7, bars = 900): Candle[] =>
  generate({ scenario, seed, bars, interval: 900, startPrice: 100, volatility: 0.5 })
const bar = (high: number, low: number): Candle => ({
  time: 0,
  open: 100,
  high,
  low,
  close: 100,
  volume: 1
})
const long: Plan = { dir: 1, entry: 100, zone: [99, 101], stop: 95, targets: [105, 110, 115] }

test('every scenario yields valid, reproducible candles', () => {
  for (const s of Object.keys(SCENARIOS) as Scenario[]) {
    const c = series(s)
    assert.equal(c.length, 900)
    assert.deepEqual(c, series(s))
    assert.ok(c.every((x) => x.low > 0 && x.high >= Math.max(x.open, x.close)))
    assert.ok(c.every((x) => x.low <= Math.min(x.open, x.close)))
  }
})

test('every strategy fires on both sides somewhere', () => {
  const seen = new Set<string>()
  for (const s of Object.keys(SCENARIOS) as Scenario[]) {
    const c = series(s)
    for (let i = WARMUP; i < c.length; i += 1) {
      for (const hit of analyze(c.slice(0, i), 900, ids, 3).signals) {
        seen.add(`${hit.id}${hit.dir}`)
      }
    }
  }
  assert.deepEqual(
    ids.flatMap((id) => [`${id}1`, `${id}-1`]).filter((k) => !seen.has(k)),
    []
  )
})

test('backtest decisions never depend on later candles', async () => {
  const options = { minConfluence: 2, target: 2 as const, costPercent: 0.05 }
  const run = (c: Candle[]) => runBacktest(c, ids, options, () => {}, new AbortController().signal)
  const original = series('aleatorio')
  const cut = original[600].time
  const altered = original.map((c) =>
    c.time < cut ? c : { ...c, open: 500, high: 900, low: 1, close: 700 }
  )
  const before = (r: Awaited<ReturnType<typeof run>>) =>
    r!.combined.trades.filter((t) => t.exitTime < cut)
  const expected = before(await run(original))
  assert.ok(expected.length > 5)
  assert.deepEqual(before(await run(altered)), expected)
})

test('replay reveals one candle at a time and never a whole higher-timeframe candle early', () => {
  const base = series('alta', 1, 100)
  const cutoff = base[10].time + 1
  assert.equal(nextCutoff(base, cutoff, 900, 900), base[11].time + 1)
  const hour = nextCutoff(base, cutoff, 3600, 900)!
  assert.equal(hour, base[12].time)
  const visible = resample(
    base.filter((c) => c.time < cutoff),
    3600,
    900
  )
  assert.equal(visible.at(-1)!.close, base[10].close)
  assert.equal(nextCutoff(base, base[99].time + 1, 900, 900), null)
})

test('classification covers the four outcomes and stays open until decided', () => {
  assert.equal(classify(long, [bar(101, 99), bar(106, 99)], 5), 'correta')
  assert.equal(classify(long, [bar(101, 99), bar(101, 94)], 5), 'incorreta')
  assert.equal(classify(long, [bar(106, 94)], 5), 'inconclusiva')
  assert.equal(classify(long, [bar(101, 99), bar(101, 99)], 2), 'neutra')
  assert.equal(classify(long, [bar(101, 99)], 2), null)
})

test('a settled prediction is immutable', () => {
  const c = series('alta', 3, 200)
  const analysis = analyze(c.slice(0, 100), 900, ids, 1)
  const p: Prediction = {
    id: 'x',
    datasetId: 'd',
    datasetName: 'd',
    origin: 'd',
    asOf: c[100].time,
    createdAt: 0,
    analysis,
    outcome: 'incorreta',
    byStrategy: {}
  }
  assert.equal(settle(p, c, 900, c[199].time + 1, true).outcome, 'incorreta')
})

test('parser reads Brazilian, MetaTrader and JSON files', () => {
  const br = parseCandles(
    'Data;Abertura;Máxima;Mínima;Fechamento;Volume\n02/01/2024;1.000,50;1.010,00;990,25;1.005,75;100\n01/01/2024;10,5;11;10;10,8;5\n'
  )
  assert.deepEqual(br.candles[1], {
    time: 1704153600,
    open: 1000.5,
    high: 1010,
    low: 990.25,
    close: 1005.75,
    volume: 100
  })
  const mt = parseCandles(
    '<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\n2024.01.01\t00:15:00\t1.1\t1.3\t1.0\t1.2\t9\n2024.01.01\t00:30:00\t1.2\t1.4\t1.1\t1.3\t9'
  )
  assert.equal(mt.candles[0].time, 1704067200 + 900)
  assert.equal(mt.candles[0].open, 1.1)
  const json = parseCandles(
    '[[1704067200000,"1","3","1","2","5"],[1704067260000,"2","3","1","2","5"]]'
  )
  assert.deepEqual(
    json.candles.map((c) => c.time),
    [1704067200, 1704067260]
  )
  assert.equal(
    parseCandles('time,open,high,low,close\n2024-01-01T03:00:00-03:00,1,2,1,2\n2024-01-02,1,2,1,2')
      .candles[0].time,
    1704067200 + 6 * 3600
  )
})

test('parser counts bad rows and detects month-first dates', () => {
  const r = parseCandles(
    'date,open,high,low,close\n01/02/2024,1,2,1,2\n01/31/2024,1,2,1,2\n01/03/2024,5,2,1,2\nlixo,1,2,1,2\n01/31/2024,1,3,1,2'
  )
  assert.deepEqual([r.candles.length, r.rejected, r.duplicates], [2, 2, 1])
  assert.equal(r.candles[0].time, Date.UTC(2024, 0, 2) / 1000)
  assert.throws(() => parseCandles('data,valor\n2024-01-01,2'), /Colunas não encontradas/)
})
