import { useRef, useState } from 'react'
import { runBacktest, type BacktestOptions, type BacktestResult } from '../engine/backtest.ts'
import type { Candle } from '../engine/candles.ts'

export function useBacktest(notify: (text: string) => void) {
  const [report, setReport] = useState<{ result: BacktestResult; origin: string } | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const running = useRef<AbortController | null>(null)

  const cancel = (): void => {
    running.current?.abort()
    running.current = null
    setProgress(null)
  }
  const start = async (
    candles: Candle[],
    ids: string[],
    options: BacktestOptions,
    origin: string
  ): Promise<void> => {
    cancel()
    if (ids.length === 0) {
      notify('Marque ao menos uma estratégia.')
      return
    }
    const controller = new AbortController()
    running.current = controller
    setProgress(0)
    try {
      const result = await runBacktest(candles, ids, options, setProgress, controller.signal)
      if (result) {
        setReport({ result, origin })
      }
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    }
    if (running.current === controller) {
      cancel()
    }
  }
  const reset = (): void => {
    cancel()
    setReport(null)
  }
  return { report, progress, start, cancel, reset }
}
