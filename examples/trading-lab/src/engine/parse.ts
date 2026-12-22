import type { Candle } from './candles.ts'

export type ParseResult = { candles: Candle[]; rejected: number; duplicates: number }

const ALIASES: Record<string, string[]> = {
  date: ['date', 'data', 'datetime', 'timestamp', 'time', 'opentime', 'datahora', 't'],
  clock: ['time', 'hora', 'hour'],
  open: ['open', 'abertura', 'o'],
  high: ['high', 'maxima', 'maximo', 'max', 'h'],
  low: ['low', 'minima', 'minimo', 'min', 'l'],
  close: ['close', 'fechamento', 'ultimo', 'price', 'last', 'c'],
  volume: ['volume', 'vol', 'tickvol', 'tickvolume', 'v']
}

const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

/** Splits one delimited line, honouring double quotes. */
function split(line: string, delimiter: string): string[] {
  const out: string[] = []
  let cell = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted
    } else if (ch === delimiter && !quoted) {
      out.push(cell.trim())
      cell = ''
    } else {
      cell += ch
    }
  }
  out.push(cell.trim())
  return out
}

/** Reads 1234.56, 1.234,56 and 1,234.56: with both marks present, the last one is the decimal. */
export function parseNumber(raw: unknown, decimalComma: boolean): number {
  if (typeof raw === 'number') {
    return raw
  }
  let s = String(raw ?? '').replace(/\s/g, '')
  if (s === '') {
    return Number.NaN
  }
  const comma = s.lastIndexOf(',')
  const dot = s.lastIndexOf('.')
  const decimalIsComma = comma !== -1 && (dot !== -1 ? comma > dot : decimalComma)
  s = decimalIsComma ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  return Number(s)
}

const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(.*)$/
const ISO = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(.*)$/
const CLOCK = /^[T\s]*(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i

/** Unix seconds. Dates without an offset are read as UTC. */
export function parseTime(raw: unknown, monthFirst: boolean): number {
  const s = String(raw ?? '').trim()
  if (/^\d{9,}(\.\d+)?$/.test(s)) {
    const v = Number(s)
    return Math.floor(v > 1e11 ? v / 1000 : v)
  }
  let y: number
  let m: number
  let d: number
  let rest: string
  const iso = ISO.exec(s)
  const compact = /^(\d{4})(\d{2})(\d{2})(.*)$/.exec(s)
  const slashed = SLASHED.exec(s)
  const ymd = iso ?? compact
  if (ymd) {
    ;[y, m, d] = ymd.slice(1, 4).map(Number)
    rest = ymd[4]
  } else if (slashed) {
    const [a, b, year] = slashed.slice(1, 4).map(Number)
    ;[y, m, d] = monthFirst ? [year, a, b] : [year, b, a]
    rest = slashed[4]
  } else {
    return Number.NaN
  }
  const clock = rest.trim() ? CLOCK.exec(rest) : ['', '0', '0', '0', '']
  const date = new Date(Date.UTC(y, m - 1, d))
  if (!clock || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return Number.NaN
  }
  const zone = /([+-])(\d{2}):?(\d{2})/.exec(clock[4] ?? '')
  const offset = zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0
  return (
    date.getTime() / 1000 +
    Number(clock[1]) * 3600 +
    (Number(clock[2]) - offset) * 60 +
    Number(clock[3] ?? 0)
  )
}

function toTable(text: string): { rows: unknown[][]; decimalComma: boolean } {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (/^[[{]/.test(clean)) {
    const json: unknown = JSON.parse(clean)
    const list: unknown = Array.isArray(json)
      ? json
      : Object.values(json as object).find(Array.isArray)
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('O JSON não contém uma lista de candles.')
    }
    if (Array.isArray(list[0])) {
      return { rows: list as unknown[][], decimalComma: false }
    }
    const keys = Object.keys(list[0] as object)
    return {
      rows: [keys, ...list.map((o) => keys.map((k) => (o as Record<string, unknown>)?.[k]))],
      decimalComma: false
    }
  }
  const lines = clean.split(/\r?\n/).filter((l) => l.trim())
  const delimiter = ['\t', ';', ','].find((d) => lines[0]?.includes(d))
  if (!delimiter) {
    throw new Error('Separador não reconhecido. Use vírgula, ponto e vírgula ou tabulação.')
  }
  return { rows: lines.map((l) => split(l, delimiter)), decimalComma: delimiter !== ',' }
}

function findColumns(header: unknown[]): Record<string, number> {
  const names = header.map((h) => normalize(String(h)))
  const columns: Record<string, number> = {}
  for (const [field, aliases] of Object.entries(ALIASES)) {
    columns[field] = -1
    for (const alias of aliases) {
      const i = names.indexOf(alias)
      if (columns[field] === -1 && i !== -1 && !(field === 'clock' && i === columns.date)) {
        columns[field] = i
      }
    }
  }
  return columns
}

/** Reads CSV or JSON candles. Invalid rows are counted, never silently repaired. */
export function parseCandles(text: string): ParseResult {
  const { rows, decimalComma } = toTable(text)
  const hasHeader = rows[0].some((c) => /[a-z]{3,}|^[tohlcv]$/i.test(String(c)))
  const columns = hasHeader
    ? findColumns(rows[0])
    : { date: 0, clock: -1, open: 1, high: 2, low: 3, close: 4, volume: 5 }
  const missing = ['date', 'open', 'high', 'low', 'close'].filter((f) => columns[f] === -1)
  if (missing.length) {
    throw new Error(`Colunas não encontradas: ${missing.join(', ')}.`)
  }
  const body = hasHeader ? rows.slice(1) : rows
  // Day first unless some row proves otherwise.
  const monthFirst = body.some((r) => Number(SLASHED.exec(String(r[columns.date]))?.[2]) > 12)
  const byTime = new Map<number, Candle>()
  let rejected = 0
  let duplicates = 0
  for (const r of body) {
    const clock = columns.clock === -1 ? '' : ` ${String(r[columns.clock])}`
    const time = parseTime(`${String(r[columns.date])}${clock}`, monthFirst)
    const [open, high, low, close] = ['open', 'high', 'low', 'close'].map((f) =>
      parseNumber(r[columns[f]], decimalComma)
    )
    const volume = columns.volume === -1 ? 0 : parseNumber(r[columns.volume], decimalComma)
    const valid =
      [time, open, high, low, close].every((v) => Number.isFinite(v) && v > 0) &&
      high >= Math.max(open, close) &&
      low <= Math.min(open, close)
    if (!valid) {
      rejected++
      continue
    }
    if (byTime.has(time)) {
      duplicates++
    }
    byTime.set(time, { time, open, high, low, close, volume: Math.max(volume || 0, 0) })
  }
  const candles = [...byTime.values()].toSorted((a, b) => a.time - b.time)
  if (candles.length < 2) {
    throw new Error(`Nenhuma série válida: ${rejected} de ${body.length} linhas recusadas.`)
  }
  return { candles, rejected, duplicates }
}
