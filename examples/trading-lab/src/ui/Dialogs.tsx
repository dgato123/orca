import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Dataset } from '../db.ts'
import { inferInterval, TIMEFRAMES } from '../engine/candles.ts'
import { SCENARIO_IDS, SCENARIOS } from '../engine/generate.ts'
import { parseCandles } from '../engine/parse.ts'
import { createSynthetic } from './demo.ts'
import { formatInterval } from './format.ts'

const MAX_FILE_MB = 25

function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} onCancel={props.onClose} aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <button type="button" className="icon" aria-label="Fechar" onClick={props.onClose}>
          ✕
        </button>
      </header>
      {props.children}
    </dialog>
  )
}

type Props = { onClose: () => void; onCreate: (d: Dataset, note: string) => void }

export function ImportDialog({ onClose, onCreate }: Props) {
  const [error, setError] = useState('')
  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const file = form.get('file')
    try {
      if (!(file instanceof File)) {
        throw new Error('Escolha um arquivo.')
      }
      if (file.size > MAX_FILE_MB * 1e6) {
        throw new Error(`O arquivo passa de ${MAX_FILE_MB} MB.`)
      }
      const { candles, rejected, duplicates } = parseCandles(await file.text())
      const name = String(form.get('name')).trim() || file.name.replace(/\.\w+$/, '')
      onCreate(
        {
          id: crypto.randomUUID(),
          name,
          kind: 'importado',
          source: `arquivo ${file.name}`,
          interval: inferInterval(candles),
          candles,
          createdAt: Date.now()
        },
        `${candles.length} candles importados, ${rejected} linhas recusadas, ${duplicates} duplicadas.`
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return (
    <Dialog title="Importar dados históricos" onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Arquivo CSV ou JSON
          <input name="file" type="file" accept=".csv,.txt,.tsv,.json" required />
        </label>
        <label>
          Nome do ativo
          <input name="name" maxLength={30} placeholder="Usa o nome do arquivo" />
        </label>
        <p className="hint">
          Colunas: data, abertura, máxima, mínima, fechamento e, se houver, volume. Aceita nomes em
          português ou inglês, exportações do MetaTrader e números com vírgula. Datas sem fuso são
          lidas como UTC. O arquivo fica só neste navegador.
        </p>
        {error && <p role="alert">{error}</p>}
        <button className="primary">Importar</button>
      </form>
    </Dialog>
  )
}

export function GenerateDialog({ onClose, onCreate }: Props) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6))
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const scenario = SCENARIO_IDS.find((s) => s === form.get('scenario')) ?? 'aleatorio'
    const name = String(form.get('name')).trim() || `SIM-${SCENARIOS[scenario]} ${seed}`
    const dataset = createSynthetic(name, {
      scenario,
      seed,
      bars: Number(form.get('bars')),
      interval: Number(form.get('interval')),
      startPrice: Number(form.get('startPrice')),
      volatility: Number(form.get('volatility'))
    })
    onCreate(dataset, `${dataset.candles.length} candles sintéticos gerados.`)
  }
  return (
    <Dialog title="Gerar simulação" onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Cenário
          <select name="scenario">
            {SCENARIO_IDS.map((id) => (
              <option key={id} value={id}>
                {SCENARIOS[id]}
              </option>
            ))}
          </select>
        </label>
        <div className="pair">
          <label>
            Timeframe base
            <select name="interval" defaultValue={900}>
              {TIMEFRAMES.slice(0, -1).map((tf) => (
                <option key={tf} value={tf}>
                  {formatInterval(tf)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Candles
            <input name="bars" type="number" min={100} max={20000} defaultValue={3000} required />
          </label>
          <label>
            Preço inicial
            <input
              name="startPrice"
              type="number"
              min={0.01}
              step="any"
              defaultValue={100}
              required
            />
          </label>
          <label>
            Volatilidade por candle (%)
            <input
              name="volatility"
              type="number"
              min={0.01}
              max={3}
              step="any"
              defaultValue={0.4}
              required
            />
          </label>
          <label>
            Semente
            <input
              type="number"
              min={0}
              max={4294967295}
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
              required
            />
          </label>
          <label>
            Nome
            <input name="name" maxLength={30} placeholder="Automático" />
          </label>
        </div>
        <p className="hint">
          Dados artificiais, para testar as ferramentas. Não provam rentabilidade no mercado real. A
          mesma semente recria o mesmo gráfico.
        </p>
        <button className="primary">Gerar</button>
      </form>
    </Dialog>
  )
}

export function ReplayDialog(props: {
  dataset: Dataset
  earliest: number
  latest: number
  onClose: () => void
  onStart: (time: number) => void
}) {
  const { dataset, earliest, latest, onClose, onStart } = props
  const [error, setError] = useState('')
  const local = (t: number): string => new Date(t * 1000).toISOString().slice(0, 16)
  const start = (time: number): void => {
    if (time < earliest || time > latest) {
      setError('Escolha uma data dentro do intervalo indicado.')
      return
    }
    onStart(time)
  }
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    start(Date.parse(`${String(new FormData(e.currentTarget).get('date'))}Z`) / 1000)
  }
  return (
    <Dialog title={`Market Replay: ${dataset.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Ocultar tudo depois de (UTC)
          <input
            name="date"
            type="datetime-local"
            min={local(earliest + 59)}
            max={local(latest)}
            defaultValue={local(earliest + (latest - earliest) * 0.6)}
            required
          />
        </label>
        <p className="hint">
          Os candles seguintes ficam fora do gráfico e do motor de análise até você avançar. Cada
          análise feita no replay é registrada e comparada com o que vier depois.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <button className="primary">Iniciar replay</button>
          <button
            type="button"
            onClick={() => start(Math.floor(earliest + Math.random() * (latest - earliest)))}
          >
            Data aleatória
          </button>
        </div>
      </form>
    </Dialog>
  )
}
