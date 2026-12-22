import { useCallback, useEffect, useState } from 'react'
import * as db from '../db.ts'
import type { Dataset, Preferences, SavedAnalysis } from '../db.ts'
import type { Prediction } from '../engine/outcome.ts'
import { STRATEGIES } from '../engine/strategies.ts'
import { createDemo } from './demo.ts'
import type { Drawing } from './shapes.ts'

const DEFAULTS: Preferences = {
  theme: 'claro',
  selected: STRATEGIES.map((s) => s.id),
  minConfluence: 3,
  datasetId: '',
  target: 2,
  costPercent: 0.05
}

/** State kept in IndexedDB; keeps working in memory when storage is unavailable. */
export function useWorkspace(notify: (text: string) => void) {
  const [ready, setReady] = useState(false)
  const [datasets, setDatasets] = useState<Dataset[]>([])
  const [prefs, setPrefs] = useState(DEFAULTS)
  const [drawingsBy, setDrawingsBy] = useState<Record<string, Drawing[]>>({})
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [saved, setSaved] = useState<SavedAnalysis[]>([])

  const persist = useCallback(
    (work: Promise<unknown>): void => {
      work.catch((cause: unknown) => {
        const detail = cause instanceof Error ? cause.message : String(cause)
        notify(`Não foi possível salvar neste navegador: ${detail}`)
      })
    },
    [notify]
  )

  useEffect(() => {
    let live = true
    const start = async (): Promise<void> => {
      try {
        const [d, p, a, drawn, stored] = await Promise.all([
          db.all('datasets'),
          db.all('predictions'),
          db.all('analyses'),
          db.all('drawings'),
          db.all('preferences')
        ])
        if (!live) {
          return
        }
        const preferences = stored[0]?.value
        const list = d.length ? d.toSorted((x, y) => x.createdAt - y.createdAt) : createDemo()
        if (!d.length) {
          list.forEach((x) => persist(db.put('datasets', x)))
        }
        const current = list.find((x) => x.id === preferences?.datasetId) ?? list[0]
        setDatasets(list)
        setPrefs({ ...DEFAULTS, ...preferences, datasetId: current.id })
        setPredictions(p)
        setSaved(a)
        setDrawingsBy(Object.fromEntries(drawn.map((x) => [x.id, x.items])))
      } catch {
        if (live) {
          setDatasets(createDemo())
          notify('Armazenamento indisponível: nada será guardado nesta sessão.')
        }
      }
      setReady(true)
    }
    void start()
    return () => {
      live = false
    }
  }, [persist, notify])

  const patchPrefs = (patch: Partial<Preferences>): void => {
    const value = { ...prefs, ...patch }
    setPrefs(value)
    persist(db.put('preferences', { id: 'preferences', value }))
  }

  return {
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
  }
}
