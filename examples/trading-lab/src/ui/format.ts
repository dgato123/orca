export const COLORS = {
  up: '#12996f',
  down: '#d9434e',
  primary: '#1d5fd6',
  alternative: '#d92d3a',
  liquidity: '#8a4fd0',
  zone: '#c27a0a',
  neutral: '#76808f'
}

export function formatPrice(p: number): string {
  const digits = p >= 1000 ? 1 : p >= 10 ? 2 : p >= 1 ? 5 : 6
  return p.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
export function formatInterval(s: number): string {
  if (s % 604800 === 0) {
    return `${s / 604800}S`
  }
  if (s % 86400 === 0) {
    return `${s / 86400}D`
  }
  return s % 3600 === 0 ? `${s / 3600}h` : `${+(s / 60).toFixed(1)}m`
}
/** Data times are shown in UTC, the zone they are stored in. */
export const formatTime = (t: number): string =>
  new Date(t * 1000).toLocaleString('pt-BR', {
    timeZone: 'UTC',
    dateStyle: 'short',
    timeStyle: 'short'
  })
export const formatPercent = (f: number | null): string =>
  f === null ? '—' : f.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
export const formatR = (r: number): string =>
  `${r > 0 ? '+' : ''}${r.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}R`
export const tone = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'down' : '')
export const kindLabel = (kind: string): string => (kind === 'ao vivo' ? kind : `${kind}s`)
