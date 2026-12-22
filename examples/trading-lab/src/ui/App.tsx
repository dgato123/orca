import { useCallback, useMemo, useState } from 'react'
import * as db from '../db.ts'
import type { Dataset, SavedAnalysis } from '../db.ts'
import { analyze, WARMUP, type Analysis } from '../engine/analyze.ts'
import { lowerBound, nextCutoff, resample } from '../engine/candles.ts'
import { settle, type Prediction } from '../engine/outcome.ts'
import { AssetList } from './AssetList.tsx'
import { BacktestPanel } from './BacktestPanel.tsx'
import { Chart } from './Chart.tsx'
import { GenerateDialog, ImportDialog, ReplayDialog } from './Dialogs.tsx'
import { formatInterval, formatTime } from './format.ts'
import { AnalysisPanel, PredictionsPanel, SavedPanel, StrategiesPanel } from './Panels.tsx'
import { analysisShapes, predictionShapes, type Drawing, type Tool } from './shapes.ts'
import { Toast, type ToastMessage } from './Toast.tsx'
import { Toolbar } from './Toolbar.tsx'
import { TopBar } from './TopBar.tsx'
import { useBacktest } from './use-backtest.ts'
import { useWorkspace } from './use-workspace.ts'

const TABS = [
  { id: 'analise', label: 'Análise' },
  { id: 'estrategias', label: 'Estratégias' },
  { id: 'replay', label: 'Previsões' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'salvas', label: 'Salvas' }
] as const
type Tab = (typeof TABS)[number]['id']

const NO_DRAWINGS: Drawing[] = []

const originOf = (d: Dataset): string => `Dados ${d.kind}s: ${d.source}.`

export function App() {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const notify = useCallback((text: string): void => setToast({ text }), [])
  const {
    ready,
    datasets,
    setDatasets,
    prefs,
    patchPrefs,
    drawingsBy,
    setDrawingsBy,
    predictions,
    setPredictions,
    saved,
    setSaved,
    persist
  } = useWorkspace(notify)
  const dataset = datasets.find((d) => d.id === prefs.datasetId) ?? datasets[0]
  const base = dataset?.interval ?? 900
  // null follows the asset's own timeframe.
  const [chosenTf, setTf] = useState<number | null>(null)
  const tf = chosenTf ?? base
  const [cutoff, setCutoff] = useState<number | null>(null)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [showPrediction, setShowPrediction] = useState(true)
  const [tool, setTool] = useState<Tool>('cursor')
  const [tab, setTab] = useState<Tab>('analise')
  const [dialog, setDialog] = useState<'import' | 'generate' | 'replay' | null>(null)
  const backtest = useBacktest(notify)

  const drawings = drawingsBy[dataset?.id] ?? NO_DRAWINGS

  const changeDrawings = (value: Drawing[]): void => {
    setDrawingsBy((now) => ({ ...now, [dataset.id]: value }))
    persist(db.put('drawings', { id: dataset.id, items: value }))
  }

  const revealed = useMemo(() => {
    const candles = dataset?.candles ?? []
    return cutoff === null ? candles : candles.slice(0, lowerBound(candles, cutoff))
  }, [dataset, cutoff])
  const visible = useMemo(() => resample(revealed, tf, base), [revealed, tf, base])
  const shapes = useMemo(
    () =>
      analysis
        ? [...analysisShapes(analysis), ...(showPrediction ? predictionShapes(analysis) : [])]
        : [],
    [analysis, showPrediction]
  )

  if (!ready || !dataset) {
    return <p className="loading">Carregando o laboratório…</p>
  }

  const origin = originOf(dataset)
  const own = predictions.filter((p) => p.datasetId === dataset.id)

  const select = (d: Dataset): void => {
    backtest.reset()
    patchPrefs({ datasetId: d.id })
    setTf(null)
    setCutoff(null)
    setAnalysis(null)
    // A pending undo could restore an analysis that belongs to another asset.
    setToast(null)
  }
  const create = (d: Dataset, note: string): void => {
    setDatasets([...datasets, d])
    persist(db.put('datasets', d))
    select(d)
    setDialog(null)
    setToast({ text: note })
  }
  const removeDataset = (d: Dataset): void => {
    const rest = datasets.filter((x) => x.id !== d.id)
    setDatasets(rest)
    persist(db.remove('datasets', d.id))
    if (d.id === dataset.id) {
      select(rest[0])
    }
    setToast({
      text: `${d.name} removido.`,
      undo: () => {
        setDatasets((now) => [...now, d])
        persist(db.put('datasets', d))
      }
    })
  }

  const track = (list: Prediction[], reveal: number, ended: boolean): void => {
    const settled = list.map((p) =>
      p.datasetId === dataset.id ? settle(p, dataset.candles, base, reveal, ended) : p
    )
    setPredictions(settled)
    settled
      .filter((p) => p.datasetId === dataset.id)
      .forEach((p) => persist(db.put('predictions', p)))
  }

  const runAnalysis = (): void => {
    if (prefs.selected.length === 0) {
      setTab('estrategias')
      setToast({ text: 'Marque ao menos uma estratégia.' })
      return
    }
    if (visible.length < WARMUP) {
      setToast({
        text: `A análise precisa de ${WARMUP} candles; ${formatInterval(tf)} tem ${visible.length}.`
      })
      return
    }
    const a = analyze(visible, tf, prefs.selected, prefs.minConfluence)
    setAnalysis(a)
    setShowPrediction(true)
    setTab('analise')
    if (cutoff !== null) {
      const setup = [...prefs.selected].toSorted().join('+')
      const id = [dataset.id, tf, cutoff, prefs.minConfluence, setup].join('|')
      if (!predictions.some((p) => p.id === id)) {
        const prediction: Prediction = {
          id,
          datasetId: dataset.id,
          datasetName: dataset.name,
          origin,
          asOf: cutoff,
          createdAt: Date.now(),
          analysis: a,
          outcome: null,
          byStrategy: {}
        }
        track([...predictions, prediction], cutoff, false)
      }
    }
  }
  const togglePrediction = (): void => {
    if (analysis) {
      setShowPrediction(!showPrediction)
    } else {
      runAnalysis()
    }
  }
  const advance = (): void => {
    if (cutoff === null) {
      setToast({ text: 'NEXT CANDLE funciona dentro do MARKET REPLAY.' })
      return
    }
    const next = nextCutoff(dataset.candles, cutoff, tf, base)
    if (next === null) {
      track(predictions, cutoff, true)
      setToast({ text: 'Fim dos dados. Previsões em aberto ficaram inconclusivas.' })
      return
    }
    setCutoff(next)
    track(predictions, next, false)
  }
  const startReplay = (time: number): void => {
    backtest.reset()
    setCutoff(time + 1)
    setAnalysis(null)
    setToast(null)
    setDialog(null)
    setTab('replay')
  }
  const toggleReplay = (): void => {
    if (cutoff === null) {
      setDialog('replay')
    } else {
      setCutoff(null)
    }
  }
  const startBacktest = (): void => {
    setTab('backtest')
    const { selected, minConfluence, target, costPercent } = prefs
    const label = `${dataset.name}, ${formatInterval(tf)}. ${origin}`
    void backtest.start(visible, selected, { minConfluence, target, costPercent }, label)
  }
  const clear = (): void => {
    if (!analysis && drawings.length === 0) {
      return
    }
    changeDrawings([])
    setAnalysis(null)
    setToast({
      text: 'Desenhos e análise removidos do gráfico.',
      undo: () => {
        changeDrawings(drawings)
        setAnalysis(analysis)
      }
    })
  }
  const save = (): void => {
    if (!analysis) {
      setToast({ text: 'Não há análise no gráfico para salvar.' })
      return
    }
    const entry: SavedAnalysis = {
      id: crypto.randomUUID(),
      datasetId: dataset.id,
      datasetName: dataset.name,
      origin,
      savedAt: Date.now(),
      analysis
    }
    db.put('analyses', entry).then(
      () => {
        setSaved((now) => [...now, entry])
        setTab('salvas')
        setToast({ text: 'Análise salva neste navegador.' })
      },
      (cause: unknown) => setToast({ text: `A análise não foi salva: ${String(cause)}` })
    )
  }
  /** Reopens a stored analysis over the full history, to compare it with what followed. */
  const reopen = (datasetId: string, a: Analysis): void => {
    const target = datasets.find((d) => d.id === datasetId)
    if (!target) {
      setToast({ text: 'O ativo desta análise foi removido.' })
      return
    }
    if (target.id !== dataset.id) {
      select(target)
    }
    setCutoff(null)
    setTf(a.tf)
    setAnalysis(a)
    setShowPrediction(true)
  }
  const removeSaved = (s: SavedAnalysis): void => {
    setSaved(saved.filter((x) => x.id !== s.id))
    persist(db.remove('analyses', s.id))
    setToast({
      text: 'Análise excluída.',
      undo: () => {
        setSaved((now) => [...now, s])
        persist(db.put('analyses', s))
      }
    })
  }

  const actions: { label: string; run: () => void; pressed?: boolean; main?: boolean }[] = [
    { label: 'IMPORT HISTORICAL DATA', run: () => setDialog('import') },
    { label: 'GENERATE SIMULATION', run: () => setDialog('generate') },
    { label: 'ANALYZE CHART', run: runAnalysis, main: true },
    { label: 'SHOW PREDICTION', run: togglePrediction, pressed: !!analysis && showPrediction },
    { label: 'NEXT CANDLE', run: advance },
    { label: 'MARKET REPLAY', run: toggleReplay, pressed: cutoff !== null },
    { label: 'RUN BACKTEST', run: startBacktest },
    { label: 'CLEAR DRAWINGS', run: clear },
    { label: 'SAVE ANALYSIS', run: save }
  ]
  const earliest = dataset.candles[Math.min(WARMUP, dataset.candles.length - 1)].time
  // Leaves at least one hidden candle to reveal.
  const latest = dataset.candles.at(-2)!.time

  return (
    <div className="app" data-tema={prefs.theme}>
      <TopBar
        datasets={datasets}
        current={dataset}
        tf={tf}
        theme={prefs.theme}
        onSelect={select}
        onTimeframe={setTf}
        onTheme={(theme) => patchPrefs({ theme })}
      />

      <nav className="actions" aria-label="Controles principais">
        {actions.map((a) => (
          <button
            key={a.label}
            className={a.main ? 'primary' : ''}
            aria-pressed={a.pressed}
            onClick={a.run}
          >
            {a.label}
          </button>
        ))}
      </nav>

      <p className={`origin ${dataset.kind === 'sintético' ? 'synthetic' : ''}`}>
        <b>DADOS {dataset.kind.toUpperCase()}S</b>
        <span>{dataset.source}</span>
        {cutoff !== null && (
          <b className="replay">REPLAY até {formatTime(revealed.at(-1)?.time ?? cutoff)} UTC</b>
        )}
      </p>

      <Toolbar tool={tool} onTool={setTool} />

      <main>
        <Chart
          candles={visible}
          tf={tf}
          theme={prefs.theme}
          viewKey={`${dataset.id}|${tf}|${cutoff !== null}|${analysis?.time ?? ''}`}
          focus={analysis?.time ?? null}
          shapes={shapes}
          drawings={drawings}
          tool={tool}
          onDraw={(d) => {
            changeDrawings([...drawings, d])
            setTool('cursor')
          }}
          onErase={(id) => changeDrawings(drawings.filter((d) => d.id !== id))}
        />
      </main>

      <aside>
        <AssetList
          datasets={datasets}
          current={dataset}
          revealed={revealed}
          onSelect={select}
          onRemove={removeDataset}
        />
        <div className="tabs" role="tablist">
          {TABS.map(({ id, label }) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <section
          className="panel"
          role="tabpanel"
          aria-label={TABS.find((t) => t.id === tab)?.label}
        >
          {tab === 'analise' && <AnalysisPanel analysis={analysis} origin={origin} />}
          {tab === 'estrategias' && (
            <StrategiesPanel
              selected={prefs.selected}
              minConfluence={prefs.minConfluence}
              onSelect={(selected) => patchPrefs({ selected })}
              onConfluence={(minConfluence) => patchPrefs({ minConfluence })}
            />
          )}
          {tab === 'replay' && (
            <PredictionsPanel predictions={own} onOpen={(p) => reopen(p.datasetId, p.analysis)} />
          )}
          {tab === 'backtest' && (
            <BacktestPanel
              result={backtest.report?.result ?? null}
              resultOrigin={backtest.report?.origin ?? ''}
              progress={backtest.progress}
              options={prefs}
              onOptions={({ target, costPercent }) => patchPrefs({ target, costPercent })}
              onCancel={backtest.cancel}
            />
          )}
          {tab === 'salvas' && (
            <SavedPanel
              saved={saved}
              onOpen={(s) => reopen(s.datasetId, s.analysis)}
              onRemove={removeSaved}
            />
          )}
        </section>
      </aside>

      <footer>
        Simulação educacional: sem dinheiro real, sem ordens, sem corretora. Gráficos com{' '}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          TradingView Lightweight Charts™
        </a>
      </footer>

      {toast && <Toast {...toast} onClose={() => setToast(null)} />}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} onCreate={create} />}
      {dialog === 'generate' && (
        <GenerateDialog onClose={() => setDialog(null)} onCreate={create} />
      )}
      {dialog === 'replay' && (
        <ReplayDialog
          dataset={dataset}
          earliest={earliest}
          latest={latest}
          onClose={() => setDialog(null)}
          onStart={startReplay}
        />
      )}
    </div>
  )
}
