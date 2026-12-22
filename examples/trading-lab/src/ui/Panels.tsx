import type { ReactNode } from 'react'
import type { SavedAnalysis } from '../db.ts'
import { HORIZON, type Analysis } from '../engine/analyze.ts'
import { MAX_CANDLES, type BacktestOptions, type BacktestResult } from '../engine/backtest.ts'
import { tally, type Prediction } from '../engine/outcome.ts'
import { STRATEGIES } from '../engine/strategies.ts'
import { formatInterval, formatPercent, formatPrice, formatR, formatTime } from './format.ts'

const nameOf = (id: string): string => STRATEGIES.find((s) => s.id === id)?.name ?? id
const BIAS = { '1': 'Viés de alta', '-1': 'Viés de baixa', '0': 'Sem direção definida' }
const biasOf = (a: Analysis): string => BIAS[`${a.dir}`]
const tone = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'down' : '')

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl>
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function AnalysisPanel({
  analysis: a,
  origin
}: {
  analysis: Analysis | null
  origin: string
}) {
  if (!a) {
    return (
      <p className="hint">
        Nenhuma análise ainda. Toque em ANALYZE CHART para desenhar níveis, zonas e cenários.
      </p>
    )
  }
  return (
    <>
      <h3 className={tone(a.dir)}>{biasOf(a)}</h3>
      <p className="hint">
        {formatInterval(a.tf)}, candle de {formatTime(a.time)} UTC. {origin}
      </p>
      <Facts
        items={[
          ['Concordância', `${a.score > 0 ? '+' : ''}${a.score}`],
          ['Sinais', `${a.signals.length} de ${a.strategyIds.length}`],
          ['ATR 14', a.atr.toLocaleString('pt-BR', { maximumSignificantDigits: 3 })]
        ]}
      />
      <p className="hint">
        Concordância mede quanto as estratégias apontam para o mesmo lado, de −100 a +100. Não é
        probabilidade de acerto.
      </p>
      {a.plan ? (
        <>
          <h4>Plano hipotético</h4>
          <Facts
            items={[
              ['Entrada', `${formatPrice(a.plan.zone[0])} a ${formatPrice(a.plan.zone[1])}`],
              [
                'Stop',
                <span key="stop" className="down">
                  {formatPrice(a.plan.stop)}
                </span>
              ],
              ...a.plan.targets.map((p, i): [string, ReactNode] => [
                `TP${i + 1} (${i + 1}R)`,
                <span key={i} className="up">
                  {formatPrice(p)}
                </span>
              ])
            ]}
          />
        </>
      ) : (
        <p>Confluência insuficiente para um plano. O gráfico mostra só os cenários de faixa.</p>
      )}
      <h4>Sinais</h4>
      {a.signals.length === 0 && <p className="hint">Nenhuma estratégia sinalizou neste candle.</p>}
      <ul className="list">
        {a.signals.map((s) => (
          <li key={s.id}>
            <b className={tone(s.dir)}>{s.dir === 1 ? '▲' : '▼'}</b>
            <span>
              {s.name}
              <small>{s.reason}</small>
            </span>
            <span>{Math.round(s.strength * 100)}</span>
          </li>
        ))}
      </ul>
      <p className="hint">
        O cenário principal (azul) e o alternativo (vermelho tracejado) são hipóteses geométricas
        baseadas em ATR e estrutura. Nenhum movimento é garantido.
      </p>
    </>
  )
}

export function StrategiesPanel(props: {
  selected: string[]
  minConfluence: number
  onSelect: (ids: string[]) => void
  onConfluence: (n: number) => void
}) {
  const { selected, minConfluence, onSelect, onConfluence } = props
  return (
    <>
      <div className="row">
        <button onClick={() => onSelect(STRATEGIES.map((s) => s.id))}>Todas</button>
        <button onClick={() => onSelect([])}>Nenhuma</button>
        <label className="inline">
          Confluência mínima
          <select value={minConfluence} onChange={(e) => onConfluence(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {[...new Set(STRATEGIES.map((s) => s.group))].map((group) => (
        <fieldset key={group}>
          <legend>{group}</legend>
          {STRATEGIES.filter((s) => s.group === group).map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={(e) =>
                  onSelect(
                    e.target.checked ? [...selected, s.id] : selected.filter((x) => x !== s.id)
                  )
                }
              />
              <span>
                {s.name}
                <small>{s.description}</small>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
    </>
  )
}

export function PredictionsPanel(props: {
  predictions: Prediction[]
  onOpen: (p: Prediction) => void
}) {
  const { predictions, onOpen } = props
  if (predictions.length === 0) {
    return (
      <p className="hint">
        Nenhuma previsão registrada para este ativo. Inicie o MARKET REPLAY, peça uma análise e
        avance com NEXT CANDLE.
      </p>
    )
  }
  const total = tally(predictions.map((p) => p.outcome))
  const rows = STRATEGIES.map((s) => ({
    ...s,
    ...tally(predictions.map((p) => p.byStrategy[s.id]))
  })).filter((r) => r.correta + r.incorreta + r.neutra + r.inconclusiva > 0)
  return (
    <>
      <Facts
        items={[
          ['Acerto', formatPercent(total.hitRate)],
          ['Corretas', total.correta],
          ['Incorretas', total.incorreta],
          ['Neutras', total.neutra],
          ['Inconclusivas', total.inconclusiva]
        ]}
      />
      <p className="hint">
        Correta: TP1 antes do stop. Incorreta: stop antes do TP1. Neutra: sem direção ou nenhum dos
        dois em {HORIZON} candles. Inconclusiva: os dois no mesmo candle ou fim dos dados. TP1 e
        stop ficam à mesma distância, então o acaso acerta perto de 50%.
      </p>
      <h4>Registro</h4>
      <ul className="list">
        {predictions
          .toSorted((a, b) => b.createdAt - a.createdAt)
          .map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => onOpen(p)}>
                {biasOf(p.analysis)}, {formatInterval(p.analysis.tf)}
                <small>{formatTime(p.analysis.time)} UTC</small>
              </button>
              <span className={`tag ${p.outcome ?? 'aberta'}`}>{p.outcome ?? 'em aberto'}</span>
            </li>
          ))}
      </ul>
      {rows.length > 0 && (
        <>
          <h4>Por estratégia</h4>
          <table>
            <thead>
              <tr>
                <th>Estratégia</th>
                <th title="Corretas">C</th>
                <th title="Incorretas">I</th>
                <th title="Neutras e inconclusivas">N</th>
                <th>Acerto</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{r.correta}</td>
                  <td>{r.incorreta}</td>
                  <td>{r.neutra + r.inconclusiva}</td>
                  <td>{formatPercent(r.hitRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}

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
            onChange={(e) => onOptions({ ...options, target: Number(e.target.value) as 1 | 2 | 3 })}
          >
            <option value={1}>TP1 (1R)</option>
            <option value={2}>TP2 (2R)</option>
            <option value={3}>TP3 (3R)</option>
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

export function SavedPanel(props: {
  saved: SavedAnalysis[]
  onOpen: (s: SavedAnalysis) => void
  onRemove: (s: SavedAnalysis) => void
}) {
  if (props.saved.length === 0) {
    return <p className="hint">Nenhuma análise salva. Use SAVE ANALYSIS depois de analisar.</p>
  }
  return (
    <ul className="list">
      {props.saved
        .toSorted((a, b) => b.savedAt - a.savedAt)
        .map((s) => (
          <li key={s.id}>
            <button className="link" onClick={() => props.onOpen(s)}>
              {s.datasetName}, {formatInterval(s.analysis.tf)}: {biasOf(s.analysis)}
              <small>
                {formatTime(s.analysis.time)} UTC. {s.origin}
              </small>
            </button>
            <button
              className="icon"
              aria-label={`Excluir análise de ${s.datasetName}`}
              onClick={() => props.onRemove(s)}
            >
              ✕
            </button>
          </li>
        ))}
    </ul>
  )
}
