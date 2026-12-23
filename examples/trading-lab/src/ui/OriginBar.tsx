import type { Dataset } from '../db.ts'
import { formatTime, kindLabel } from './format.ts'
import type { LiveStatus } from './use-live-market.ts'

export function OriginBar(props: {
  dataset: Dataset
  status: LiveStatus
  replayUntil: number | null
}) {
  const { dataset, status, replayUntil } = props
  const live = dataset.kind === 'ao vivo'
  const warn = dataset.kind === 'sintético' || (live && status === 'sem conexão')
  return (
    <p className={`origin ${warn ? 'synthetic' : ''}`}>
      <b>DADOS {kindLabel(dataset.kind).toUpperCase()}</b>
      <span>{dataset.source}</span>
      {live && (
        <span role="status">
          {status === 'ao vivo' && 'Atualizando em tempo real'}
          {status === 'conectando' && 'Conectando…'}
          {status === 'sem conexão' && 'Sem conexão com a Kraken: preços parados, tentando de novo'}
        </span>
      )}
      {replayUntil !== null && <b className="replay">REPLAY até {formatTime(replayUntil)} UTC</b>}
    </p>
  )
}
