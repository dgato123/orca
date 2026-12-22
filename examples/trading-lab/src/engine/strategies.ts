import type { Dir } from './candles.ts'
import {
  adverse,
  against,
  beyond,
  candlePattern,
  doubleExtreme,
  flag,
  headAndShoulders,
  triangle,
  word,
  type Hit
} from './patterns.ts'
import type { Context } from './structure.ts'

export type Strategy = {
  id: string
  name: string
  group: 'Tendência' | 'Momento' | 'Volatilidade' | 'Estrutura' | 'Padrões'
  description: string
  run: (x: Context) => Hit | null
}

const DIRS: Dir[] = [1, -1]
const clamp = (v: number): number => Math.max(0.2, Math.min(1, v))
const volumeOk = (x: Context, factor: number): boolean =>
  !x.volumeAverage[x.n] || x.c[x.n].volume >= factor * x.volumeAverage[x.n]

/** Runs a rule written for the long side on both sides. */
function bothSides(rule: (x: Context, d: Dir) => Omit<Hit, 'dir'> | null) {
  return (x: Context): Hit | null => {
    for (const dir of DIRS) {
      const hit = rule(x, dir)
      if (hit) {
        return { dir, ...hit }
      }
    }
    return null
  }
}

export const STRATEGIES: Strategy[] = [
  {
    id: 'ema',
    name: 'Tendência por médias',
    group: 'Tendência',
    description: 'MME 20 e 50 alinhadas com o preço; MMS 200 como filtro quando disponível.',
    run: bothSides((x, d) => {
      const gap = d * (x.ema20[x.n] - x.ema50[x.n])
      const filtered = d * (x.close[x.n] - x.sma200[x.n]) < 0
      return gap > 0.2 * x.a && d * (x.close[x.n] - x.ema20[x.n]) > 0 && !filtered
        ? {
            strength: clamp(gap / (2 * x.a)),
            reason: `Preço e MMEs alinhados em ${word(d, 'alta', 'baixa')}`
          }
        : null
    })
  },
  {
    id: 'pullback',
    name: 'Pullback na média',
    group: 'Tendência',
    description: 'Recuo até a MME 20 dentro da tendência, com retomada.',
    run: bothSides((x, d) => {
      const trending = d * (x.ema20[x.n] - x.ema50[x.n]) > 0.4 * x.a
      const touched = [0, 1, 2].some((k) => d * (adverse(x, x.n - k, d) - x.ema20[x.n - k]) <= 0)
      const resumed =
        d * (x.close[x.n] - x.ema20[x.n]) > 0 && d * (x.close[x.n] - x.c[x.n].open) > 0.2 * x.a
      return trending && touched && resumed
        ? { strength: 0.8, reason: `Pullback na MME 20 e retomada de ${word(d, 'alta', 'baixa')}` }
        : null
    })
  },
  {
    id: 'adx',
    name: 'ADX / DMI',
    group: 'Tendência',
    description: 'Força direcional: ADX acima de 25 com DI dominante.',
    run: bothSides((x, d) => {
      const { adx, plus, minus } = x.adx
      return adx[x.n] > 25 && d * (plus[x.n] - minus[x.n]) > 5
        ? {
            strength: clamp(adx[x.n] / 50),
            reason: `ADX em ${adx[x.n].toFixed(0)}, DI${word(d, '+', '−')} dominante`
          }
        : null
    })
  },
  {
    id: 'vwap',
    name: 'Cruzamento da VWAP',
    group: 'Tendência',
    description: 'Preço cruza a VWAP móvel de 50 candles com volume.',
    run: bothSides((x, d) =>
      d * (x.close[x.n] - x.vwap[x.n]) > 0.1 * x.a &&
      d * (x.close[x.n - 3] - x.vwap[x.n - 3]) < 0 &&
      volumeOk(x, 1)
        ? { strength: 0.6, reason: `Cruzou a VWAP para ${word(d, 'cima', 'baixo')}` }
        : null
    )
  },
  {
    id: 'macd',
    name: 'MACD',
    group: 'Momento',
    description: 'Histograma (12, 26, 9) muda de sinal nos últimos 3 candles.',
    run: bothSides((x, d) =>
      d * x.macd[x.n] > 0 && d * x.macd[x.n - 3] < 0
        ? { strength: 0.6, reason: `MACD cruzou para ${word(d, 'cima', 'baixo')}` }
        : null
    )
  },
  {
    id: 'rsi',
    name: 'IFR sobrecomprado/sobrevendido',
    group: 'Momento',
    description: 'IFR 14 sai da região extrema (30/70).',
    run: bothSides((x, d) => {
      const edge = d === 1 ? 30 : 70
      const extreme = [1, 2, 3].some((k) => d * (x.rsi[x.n - k] - edge) < 0)
      return extreme && d * (x.rsi[x.n] - x.rsi[x.n - 1]) > 0 && d * (x.rsi[x.n] - edge) > 0
        ? {
            strength: 0.7,
            reason: `IFR ${x.rsi[x.n].toFixed(0)} saindo de ${word(d, 'sobrevenda', 'sobrecompra')}`
          }
        : null
    })
  },
  {
    id: 'divergence',
    name: 'Divergência de IFR',
    group: 'Momento',
    description: 'Preço faz novo extremo e o IFR não confirma.',
    run: bothSides((x, d) => {
      const [s1, s2] = against(x, d).slice(-2)
      return s2 &&
        x.n - s2.i < 10 &&
        d * (s2.p - s1.p) < -0.2 * x.a &&
        d * (x.rsi[s2.i] - x.rsi[s1.i]) > 3
        ? {
            strength: 0.8,
            reason: `Divergência de ${word(d, 'alta', 'baixa')} no IFR`,
            shape: [s1, s2]
          }
        : null
    })
  },
  {
    id: 'stochastic',
    name: 'Estocástico',
    group: 'Momento',
    description: '%K cruza %D em região extrema (20/80).',
    run: bothSides((x, d) => {
      const { k, d: signal } = x.stoch
      const extreme = d === 1 ? k[x.n - 1] < 25 : k[x.n - 1] > 75
      return extreme && d * (k[x.n] - signal[x.n]) > 0 && d * (k[x.n - 1] - signal[x.n - 1]) <= 0
        ? { strength: 0.5, reason: `Estocástico cruzou em ${word(d, 'sobrevenda', 'sobrecompra')}` }
        : null
    })
  },
  {
    id: 'squeeze',
    name: 'Compressão de Bollinger',
    group: 'Volatilidade',
    description: 'Fechamento fora das bandas depois de um período de compressão.',
    run: bothSides((x, d) => {
      const widths = x.bands.width
        .slice(-100)
        .filter(Number.isFinite)
        .toSorted((p, q) => p - q)
      const tight = widths[Math.floor(widths.length * 0.25)]
      const squeezed = x.bands.width.slice(-9, -1).some((w) => w <= tight)
      const band = d === 1 ? x.bands.upper : x.bands.lower
      return squeezed && d * (x.close[x.n] - band[x.n]) > 0
        ? { strength: 0.8, reason: `Expansão para ${word(d, 'cima', 'baixo')} após compressão` }
        : null
    })
  },
  {
    id: 'breakout',
    name: 'Rompimento de S/R',
    group: 'Estrutura',
    description: 'Fechamento além de um nível com dois ou mais toques, com volume acima da média.',
    run: bothSides((x, d) => {
      const level = x.levels.find(
        (l) =>
          l.touches >= 2 &&
          d * (x.close[x.n] - l.p) > 0.15 * x.a &&
          d * (x.close[x.n - 1] - l.p) <= 0
      )
      return level && volumeOk(x, 1.1)
        ? {
            strength: clamp(level.touches / 4),
            reason: `Rompeu ${word(d, 'resistência', 'suporte')} com ${level.touches} toques`
          }
        : null
    })
  },
  {
    id: 'sweep',
    name: 'Liquidity Sweep / falso rompimento',
    group: 'Estrutura',
    description: 'Pavio captura liquidez além de um extremo e o preço volta para dentro.',
    run: bothSides((x, d) => {
      const swept = against(x, d).findLast((s) => {
        if (s.i < x.n - 80 || s.i > x.n - 5 || d * (x.close[x.n] - s.p) < 0.1 * x.a) {
          return false
        }
        const recent = [0, 1, 2].some((k) => d * (adverse(x, x.n - k, d) - s.p) < -0.1 * x.a)
        const intact = x.c.slice(s.i + 1, x.n - 2).every((c) => d * (c.close - s.p) >= 0)
        return recent && intact
      })
      return swept
        ? {
            strength: 0.9,
            reason: `Varredura de liquidez ${word(d, 'abaixo do fundo', 'acima do topo')} e retorno`
          }
        : null
    })
  },
  {
    id: 'structure',
    name: 'Estrutura de mercado (BOS/CHoCH)',
    group: 'Estrutura',
    description: 'Topos e fundos ascendentes ou descendentes e quebra do último extremo.',
    run: bothSides((x, d) => {
      const [t1, t2] = beyond(x, d).slice(-2)
      const [b1, b2] = against(x, d).slice(-2)
      if (!t2 || !b2) {
        return null
      }
      const trend = d * (t2.p - t1.p) > 0 && d * (b2.p - b1.p) > 0
      const opposite = d * (t2.p - t1.p) < 0 && d * (b2.p - b1.p) < 0
      const broke = d * (x.close[x.n] - t2.p) > 0
      if (broke && opposite) {
        return {
          strength: 0.9,
          reason: `CHoCH: mudança de caráter para ${word(d, 'alta', 'baixa')}`
        }
      }
      if (trend && d * (x.close[x.n] - b2.p) > 0) {
        return broke
          ? { strength: 0.9, reason: `BOS: continuação de ${word(d, 'alta', 'baixa')}` }
          : { strength: 0.5, reason: `Topos e fundos ${word(d, 'ascendentes', 'descendentes')}` }
      }
      return null
    })
  },
  {
    id: 'fibonacci',
    name: 'Retração de Fibonacci',
    group: 'Estrutura',
    description: 'Reação entre 50% e 78,6% do último impulso.',
    run: bothSides((x, d) => {
      const end = beyond(x, d).at(-1)
      const start = end && against(x, d).findLast((s) => s.i < end.i)
      if (!end || !start || d * (end.p - start.p) < 3 * x.a) {
        return null
      }
      const depth = (end.p - adverse(x, x.n, d)) / (end.p - start.p)
      return depth >= 0.5 && depth <= 0.786 && d * (x.close[x.n] - x.c[x.n].open) > 0.2 * x.a
        ? {
            strength: 0.7,
            reason: `Reação em ${(depth * 100).toFixed(0)}% do impulso`,
            shape: [start, end]
          }
        : null
    })
  },
  {
    id: 'zones',
    name: 'Order Block / Fair Value Gap',
    group: 'Estrutura',
    description: 'Reteste de zona de desequilíbrio ainda válida.',
    run: bothSides((x, d) => {
      const zone = x.zones.findLast(
        (z) =>
          z.dir === d &&
          z.i < x.n - 3 &&
          d * (adverse(x, x.n, d) - (d === 1 ? z.hi : z.lo)) <= 0 &&
          d * (x.close[x.n] - x.c[x.n].open) > 0
      )
      return zone
        ? { strength: 0.7, reason: `Reação em ${zone.kind} de ${word(d, 'alta', 'baixa')}` }
        : null
    })
  },
  {
    id: 'candles',
    name: 'Padrões de candles',
    group: 'Padrões',
    description: 'Engolfo, martelo, estrela cadente, estrelas da manhã e da noite.',
    run: bothSides(candlePattern)
  },
  {
    id: 'patterns',
    name: 'Padrões gráficos',
    group: 'Padrões',
    description: 'Topo/fundo duplo, ombro-cabeça-ombro, triângulos e bandeiras.',
    run: bothSides(
      (x, d) => headAndShoulders(x, d) ?? doubleExtreme(x, d) ?? triangle(x, d) ?? flag(x, d)
    )
  }
]
