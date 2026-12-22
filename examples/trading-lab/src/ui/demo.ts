import type { Dataset } from '../db.ts'
import { generate, SCENARIOS, type GeneratorOptions } from '../engine/generate.ts'
import { formatInterval } from './format.ts'

export function createSynthetic(name: string, o: GeneratorOptions): Dataset {
  return {
    id: crypto.randomUUID(),
    name,
    kind: 'sintético',
    source: `${SCENARIOS[o.scenario]}, semente ${o.seed}, ${formatInterval(o.interval)}, volatilidade ${o.volatility.toLocaleString('pt-BR')}%`,
    interval: o.interval,
    candles: generate(o),
    createdAt: Date.now()
  }
}

const base = { bars: 3000, interval: 900, startPrice: 100, volatility: 0.4 }
/** First-visit assets, so the terminal opens with something to study. */
export const createDemo = (): Dataset[] => [
  createSynthetic('SIM-ALEATÓRIO', { ...base, scenario: 'aleatorio', seed: 42 }),
  createSynthetic('SIM-ALTA', { ...base, scenario: 'alta', seed: 11 }),
  createSynthetic('SIM-REVERSÃO', { ...base, scenario: 'reversao', seed: 23 }),
  createSynthetic('SIM-SWEEP', { ...base, scenario: 'sweep', seed: 5, startPrice: 2500 })
]
