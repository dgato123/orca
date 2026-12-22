import { useCallback, useEffect, useState } from 'react'
import * as db from '../db.ts'
import type { Dataset, SavedAnalysis } from '../db.ts'
import type { Prediction } from '../engine/outcome.ts'
import { STRATEGIES } from '../engine/strategies.ts'
import type { Theme } from './Chart.tsx'
import { createDemo } from './demo.ts'
import type { Drawing } from './shapes.ts'

type Preferences = {
  theme: Theme
  selected: string[]
  minConfluence: number
  datasetId: string
  target: 1 | 2 | 3
  costPercent: number
}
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
        const [d, p, a, settings] = await Promise.all([
          db.all('datasets'),
          db.all('predictions'),
          db.all('analyses'),
          db.all('settings')
        ])
        if (!live) {
          return
        }
        const stored = settings.find((s) => s.id === 'preferences')?.value as
          | Preferences
          | undefined
        const list = d.length ? d.toSorted((x, y) => x.createdAt - y.createdAt) : createDemo()
        if (!d.length) {
          list.forEach((x) => persist(db.put('datasets', x)))
        }
        const current = list.find((x) => x.id === stored?.datasetId) ?? list[0]
        setDatasets(list)
        setPrefs({ ...DEFAULTS, ...stored, datasetId: current.id })
        setPredictions(p)
        setSaved(a)
        setDrawingsBy(
          Object.fromEntries(
            list.map((x) => [
              x.id,
              (settings.find((s) => s.id === `drawings:${x.id}`)?.value ?? []) as Drawing[]
            ])
          )
        )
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
    persist(db.put('settings', { id: 'preferences', value }))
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
