import type { Dataset } from '../db.ts'
import type { Candle } from '../engine/candles.ts'
import { formatPercent, formatPrice } from './format.ts'

const sameMarket = (a: Dataset, b: Dataset): boolean =>
  a.kind === 'ao vivo' && b.kind === 'ao vivo' && a.id.split(':')[1] === b.id.split(':')[1]

export function AssetList(props: {
  datasets: Dataset[]
  current: Dataset
  revealed: Candle[]
  replaying: boolean
  onSelect: (d: Dataset) => void
  onRemove: (d: Dataset) => void
}) {
  const { datasets, current, revealed, replaying, onSelect, onRemove } = props
  const removable = datasets.filter((d) => d.kind !== 'ao vivo').length > 1
  return (
    <section aria-label="Ativos">
      <ul className="list assets">
        {datasets.map((d) => {
          // Neither the open asset nor its other timeframes may reveal prices the replay is hiding.
          const c =
            d.id === current.id ? revealed : replaying && sameMarket(d, current) ? [] : d.candles
          const last = c.at(-1)?.close
          const before = c.at(-1 - Math.max(1, Math.round(86400 / d.interval)))
          const change = last && before ? last / before.close - 1 : null
          return (
            <li key={d.id} aria-current={d.id === current.id}>
              <button className="link" onClick={() => onSelect(d)}>
                {d.name}
                <small>{d.kind}</small>
              </button>
              <span>
                {last === undefined ? '—' : formatPrice(last)}
                {change !== null && (
                  <small className={change >= 0 ? 'up' : 'down'}>{formatPercent(change)}</small>
                )}
              </span>
              {removable && d.kind !== 'ao vivo' && (
                <button
                  className="icon"
                  aria-label={`Remover ${d.name}`}
                  onClick={() => onRemove(d)}
                >
                  ✕
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
