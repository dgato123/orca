import type { Candle } from './engine/candles.ts'
import type { Analysis } from './engine/analyze.ts'
import type { Prediction } from './engine/outcome.ts'

export type Dataset = {
  id: string
  name: string
  kind: 'sintético' | 'importado'
  /** Human-readable origin: generator settings or file name. */
  source: string
  interval: number
  candles: Candle[]
  createdAt: number
}
export type SavedAnalysis = {
  id: string
  datasetId: string
  datasetName: string
  origin: string
  savedAt: number
  analysis: Analysis
}
type Stores = {
  datasets: Dataset
  predictions: Prediction
  analyses: SavedAnalysis
  settings: { id: string; value: unknown }
}
type StoreName = keyof Stores
const NAMES: StoreName[] = ['datasets', 'predictions', 'analyses', 'settings']

let connection: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('trading-lab', 1)
    request.onupgradeneeded = () => {
      for (const name of NAMES) {
        request.result.createObjectStore(name, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return connection
}

async function run<T>(
  name: StoreName,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode)
    const request = work(tx.objectStore(name))
    // Resolve on commit: a quota error can still abort after the request succeeds.
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

export const all = <N extends StoreName>(name: N): Promise<Stores[N][]> =>
  run(name, 'readonly', (s) => s.getAll())
export const put = <N extends StoreName>(name: N, value: Stores[N]): Promise<IDBValidKey> =>
  run(name, 'readwrite', (s) => s.put(value))
export const remove = (name: StoreName, id: string): Promise<undefined> =>
  run(name, 'readwrite', (s) => s.delete(id))
