export type Candle = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}
export type Dir = 1 | -1

export const TIMEFRAMES = [60, 300, 900, 1800, 3600, 14400, 86400, 604800]
const WEEK = 604800
const MONDAY = 4 * 86400 // the Unix epoch was a Thursday

export function bucketStart(time: number, tf: number): number {
  const offset = tf === WEEK ? MONDAY : 0
  return Math.floor((time - offset) / tf) * tf + offset
}

/** Most common spacing, so weekend and session gaps do not distort it. */
export function inferInterval(candles: Candle[]): number {
  const counts = new Map<number, number>()
  for (let i = 1; i < candles.length; i++) {
    const d = candles[i].time - candles[i - 1].time
    counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  let best = 86400
  let bestCount = 0
  for (const [d, count] of counts) {
    if (count > bestCount) {
      best = d
      bestCount = count
    }
  }
  return best
}

export function availableTimeframes(base: number): number[] {
  return [base, ...TIMEFRAMES.filter((tf) => tf > base && tf % base === 0)]
}

export function resample(candles: Candle[], tf: number, base: number): Candle[] {
  if (tf <= base) {
    return candles
  }
  const out: Candle[] = []
  for (const c of candles) {
    const time = bucketStart(c.time, tf)
    const last = out.at(-1)
    if (last?.time === time) {
      last.high = Math.max(last.high, c.high)
      last.low = Math.min(last.low, c.low)
      last.close = c.close
      last.volume += c.volume
    } else {
      out.push({ ...c, time })
    }
  }
  return out
}

/** Index of the first candle at or after `time`. */
export function lowerBound(candles: Candle[], time: number): number {
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (candles[mid].time < time) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

/** Exclusive cutoff that reveals exactly one more candle of `tf`, or null at the end of the data. */
export function nextCutoff(
  candles: Candle[],
  cutoff: number,
  tf: number,
  base: number
): number | null {
  const next = candles[lowerBound(candles, cutoff)]
  if (!next) {
    return null
  }
  return tf <= base ? next.time + 1 : bucketStart(next.time, tf) + tf
}
