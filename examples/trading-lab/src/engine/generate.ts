import type { Candle } from './candles.ts'

export const SCENARIO_IDS = [
  'alta',
  'baixa',
  'lateral',
  'rompimento',
  'falso',
  'sweep',
  'reversao',
  'altaVol',
  'baixaVol',
  'aleatorio'
] as const
export type Scenario = (typeof SCENARIO_IDS)[number]
export const SCENARIOS: Record<Scenario, string> = {
  alta: 'Tendência de alta',
  baixa: 'Tendência de baixa',
  lateral: 'Mercado lateralizado',
  rompimento: 'Rompimentos',
  falso: 'Falsos rompimentos',
  sweep: 'Liquidity Sweeps',
  reversao: 'Reversões',
  altaVol: 'Alta volatilidade',
  baixaVol: 'Baixa volatilidade',
  aleatorio: 'Cenários aleatórios'
}
export type GeneratorOptions = {
  scenario: Scenario
  seed: number
  bars: number
  interval: number
  startPrice: number
  /** Typical move per candle, in percent. */
  volatility: number
}

/** Mulberry32: small seeded generator, so a seed always rebuilds the same market. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Units are multiples of the volatility. `range` oscillates around the price where it starts. */
type Segment = { bars: number; drift?: number; range?: number; noise?: number; wick?: number }

function segments(scenario: Scenario, rnd: () => number): Segment[] {
  const side = rnd() < 0.5 ? -1 : 1
  const n = (min: number, max: number): number => Math.round(min + rnd() * (max - min))
  switch (scenario) {
    case 'alta':
      return [
        { bars: n(25, 45), drift: 0.35 },
        { bars: n(8, 16), drift: -0.3 }
      ]
    case 'baixa':
      return [
        { bars: n(25, 45), drift: -0.35 },
        { bars: n(8, 16), drift: 0.3 }
      ]
    case 'lateral':
      return [{ bars: n(80, 140), range: 4 }]
    case 'rompimento':
      return [
        { bars: n(50, 80), range: 3 },
        { bars: n(15, 30), drift: side * 0.8 }
      ]
    case 'falso':
      return [
        { bars: n(50, 70), range: 3 },
        { bars: 5, drift: side * 1.1 },
        { bars: n(12, 22), drift: -side * 0.8 }
      ]
    case 'sweep':
      return [
        { bars: n(45, 65), range: 3 },
        { bars: 1, wick: side * 6, noise: 0.3 },
        { bars: n(12, 24), drift: -side * 0.6 }
      ]
    case 'reversao':
      return [
        { bars: n(40, 60), drift: 0.45 },
        { bars: n(15, 25), range: 2 },
        { bars: n(40, 60), drift: -0.45 },
        { bars: n(15, 25), range: 2 }
      ]
    case 'altaVol':
      return [{ bars: n(20, 50), drift: side * 0.2, noise: 3 }]
    case 'baixaVol':
      return [{ bars: n(40, 80), drift: side * 0.05, noise: 0.3 }]
    case 'aleatorio': {
      const others = SCENARIO_IDS.filter((s) => s !== 'aleatorio')
      return segments(others[Math.floor(rnd() * others.length)], rnd)
    }
  }
}

const START = Date.UTC(2024, 0, 1) / 1000
const TICKS = 8

export function generate(o: GeneratorOptions): Candle[] {
  const rnd = seeded(o.seed)
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd())
  const vol = o.volatility / 100
  const out: Candle[] = []
  let price = Math.log(o.startPrice)
  while (out.length < o.bars) {
    for (const s of segments(o.scenario, rnd)) {
      const center = price
      const phase = 2 * Math.PI * (rnd() < 0.5 ? 0 : 0.5)
      for (let k = 0; k < s.bars && out.length < o.bars; k++) {
        const open = price
        let high = price
        let low = price
        for (let j = 0; j < TICKS; j++) {
          const noise = ((s.noise ?? 1) * vol * gauss()) / Math.sqrt(TICKS)
          if (s.range) {
            const goal = center + s.range * vol * Math.sin(phase + (2 * Math.PI * k) / 22)
            price += ((goal - price) * 0.4 + 0.6 * noise * TICKS ** 0.5) / TICKS ** 0.5
          } else {
            price += ((s.drift ?? 0) * vol) / TICKS + noise
          }
          high = Math.max(high, price)
          low = Math.min(low, price)
        }
        if (s.wick) {
          high = Math.max(high, open + s.wick * vol)
          low = Math.min(low, open + s.wick * vol)
        }
        const effort = 0.6 + (high - low) / vol / 2 + rnd() * 0.5
        out.push({
          time: START + out.length * o.interval,
          open: Math.exp(open),
          high: Math.exp(high),
          low: Math.exp(low),
          close: Math.exp(price),
          volume: Math.round(1000 * effort)
        })
      }
    }
  }
  return out
}
