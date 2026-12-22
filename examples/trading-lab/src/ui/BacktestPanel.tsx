import { HORIZON } from '../engine/analyze.ts'
import { MAX_CANDLES, type BacktestOptions, type BacktestResult } from '../engine/backtest.ts'
import { STRATEGIES } from '../engine/strategies.ts'
import { Facts } from './Facts.tsx'
import { formatPercent, formatR, formatTime, tone } from './format.ts'

const TARGETS = [1, 2, 3] as const
const nameOf = (id: string): string => STRATEGIES.find((s) => s.id === id)?.name ?? id

function Equity({ result }: { result: BacktestResult }) {
  let sum = 0
  const curve = [0, ...result.combined.trades.map((t) => (sum += t.r))]
  const lo = Math.min(...curve)
  const span = Math.max(...curve) - lo || 1
  const y = (v: number): number => 76 - (72 * (v - lo)) / span
  const points = curve.map((v, i) => `${(300 * i) / Math.max(1, curve.length - 1)},${y(v)}`)
  return (
    <svg
      className="equity"
      viewBox="0 0 300 80"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Resultado acumulado: ${formatR(sum)}`}
    >
      <line x1="0" x2="300" y1={y(0)} y2={y(0)} />
      <polyline points={points.join(' ')} />
    </svg>
  )
}

export function BacktestPanel(props: {
  result: BacktestResult | null
  resultOrigin: string
  progress: number | null
  options: Pick<BacktestOptions, 'target' | 'costPercent'>
  onOptions: (o: Pick<BacktestOptions, 'target' | 'costPercent'>) => void
  onCancel: () => void
}) {
  const { result, resultOrigin, progress, options, onOptions, onCancel } = props
  const m = result?.combined.metrics
  return (
    <>
      <div className="pair">
        <label>
          Alvo de saída
          <select
            value={options.target}
            onChange={(e) =>
              onOptions({
                ...options,
                target: TARGETS.find((t) => t === Number(e.target.value)) ?? 2
              })
            }
          >
            {TARGETS.map((t) => (
              <option key={t} value={t}>
                TP{t} ({t}R)
              </option>
            ))}
          </select>
        </label>
        <label>
          Custo por lado (%)
          <input
            type="number"
            min={0}
            max={5}
            step={0.01}
            value={options.costPercent}
            onChange={(e) =>
              onOptions({
                ...options,
                costPercent: Math.max(0, Math.min(5, Number(e.target.value)))
              })
            }
          />
        </label>
      </div>
      {progress !== null && (
        <div className="row">
          <progress value={progress} aria-label="Progresso do backtest" />
          <button onClick={onCancel}>Cancelar</button>
        </div>
      )}
      {!result && progress === null && (
        <p className="hint">
          RUN BACKTEST testa as estratégias marcadas nos candles visíveis, até os {MAX_CANDLES} mais
          recentes.
        </p>
      )}
      {result && m && (
        <>
          <p className="hint">
            {resultOrigin} {result.candles} candles, {formatTime(result.from)} a{' '}
            {formatTime(result.to)} UTC. Saída em TP{result.options.target}, custo{' '}
            {result.options.costPercent.toLocaleString('pt-BR')}% por lado, confluência{' '}
            {result.options.minConfluence}.
          </p>
          <h4>Confluência das estratégias</h4>
          <Equity result={result} />
          <Facts
            items={[
              [
                'Resultado',
                <span key="total" className={tone(m.totalR)}>
                  {formatR(m.totalR)}
                </span>
              ],
              ['Operações', m.trades],
              ['Ganhadoras', m.trades ? formatPercent(m.winRate) : '—'],
              ['Média', m.trades ? formatR(m.expectancy) : '—'],
              [
                'Fator de lucro',
                m.profitFactor === null
                  ? '—'
                  : m.profitFactor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
              ],
              ['Queda máxima', formatR(-m.maxDrawdown)]
            ]}
          />
          {m.trades < 30 && (
            <p className="hint">
              Menos de 30 operações: amostra pequena demais para concluir algo.
            </p>
          )}
          <h4>Cada estratégia sozinha</h4>
          <table>
            <thead>
              <tr>
                <th>Estratégia</th>
                <th>Op.</th>
                <th>Ganho</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {result.byStrategy
                .toSorted((a, b) => b.metrics.totalR - a.metrics.totalR)
                .map(({ id, metrics }) => (
                  <tr key={id}>
                    <td>{nameOf(id)}</td>
                    <td>{metrics.trades}</td>
                    <td>{metrics.trades ? formatPercent(metrics.winRate) : '—'}</td>
                    <td className={tone(metrics.totalR)}>{formatR(metrics.totalR)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="hint">
            1R é o risco até o stop. Entrada na abertura seguinte ao sinal; se stop e alvo caem no
            mesmo candle, conta o stop; saída forçada em {HORIZON} candles. Resultado passado ou
            sintético não prova rentabilidade futura.
          </p>
        </>
      )}
    </>
  )
}
