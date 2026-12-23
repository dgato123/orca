import type { Dataset } from '../db.ts'
import { availableTimeframes, TIMEFRAMES } from '../engine/candles.ts'
import type { Theme } from './Chart.tsx'
import { formatInterval } from './format.ts'
import { hasOwnTimeframe } from './use-live-market.ts'

export function TopBar(props: {
  datasets: Dataset[]
  current: Dataset
  tf: number
  theme: Theme
  onSelect: (d: Dataset) => void
  onTimeframe: (tf: number) => void
  onTheme: (t: Theme) => void
}) {
  const { datasets, current, tf, theme, onSelect, onTimeframe, onTheme } = props
  return (
    <header className="top">
      <h1>Laboratório Gráfico</h1>
      <select
        aria-label="Ativo"
        value={current.id}
        onChange={(e) => onSelect(datasets.find((d) => d.id === e.target.value)!)}
      >
        {datasets.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <div className="frames" role="group" aria-label="Timeframe">
        {(current.kind === 'ao vivo' && !hasOwnTimeframe(current.id)
          ? TIMEFRAMES
          : availableTimeframes(current.interval)
        ).map((x) => (
          <button key={x} aria-pressed={x === tf} onClick={() => onTimeframe(x)}>
            {formatInterval(x)}
          </button>
        ))}
      </div>
      <button className="theme" onClick={() => onTheme(theme === 'claro' ? 'escuro' : 'claro')}>
        Tema {theme === 'claro' ? 'escuro' : 'claro'}
      </button>
    </header>
  )
}
