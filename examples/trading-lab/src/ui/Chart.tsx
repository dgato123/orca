import {
  CandlestickSeries,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp
} from 'lightweight-charts'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { HORIZON } from '../engine/analyze.ts'
import { lowerBound, type Candle } from '../engine/candles.ts'
import { COLORS, formatPrice, formatTime } from './format.ts'
import { Overlay } from './overlay.ts'
import { drawingShapes, type Drawing, type Pt, type Shape, type Tool } from './shapes.ts'

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: UTCTimestamp is a nominal brand over Unix seconds.
const stamp = (seconds: number): UTCTimestamp => seconds as UTCTimestamp

const FUTURE_BARS = 40
const THEMES = {
  claro: { background: '#ffffff', text: '#3b4350', grid: '#eef0f4', border: '#dfe2e8' },
  escuro: { background: '#14171d', text: '#b9c0cc', grid: '#20242d', border: '#2c313c' }
}
export type Theme = keyof typeof THEMES

type Props = {
  candles: Candle[]
  tf: number
  theme: Theme
  /** Changing this resets the visible range. */
  viewKey: string
  /** Time the reset view is built around; the last candle when null. */
  focus: number | null
  shapes: Shape[]
  drawings: Drawing[]
  tool: Tool
  onDraw: (d: Drawing) => void
  onErase: (id: string) => void
}

export function Chart(props: Props) {
  const { candles, tf, theme, viewKey, focus, shapes, drawings, tool, onDraw, onErase } = props
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const price = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null)
  const overlay = useRef<Overlay | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [draft, setDraft] = useState<Drawing | null>(null)

  useEffect(() => {
    const c = createChart(host.current!, {
      autoSize: true,
      // Attribution is given as text in the footer, without the third-party logo.
      layout: { attributionLogo: false, fontFamily: 'system-ui, sans-serif' },
      crosshair: { mode: 0 },
      timeScale: { timeVisible: true, secondsVisible: false },
      localization: { locale: 'pt-BR', priceFormatter: formatPrice }
    })
    chart.current = c
    price.current = c.addSeries(CandlestickSeries, {
      upColor: COLORS.up,
      downColor: COLORS.down,
      wickUpColor: COLORS.up,
      wickDownColor: COLORS.down,
      borderVisible: false
    })
    volume.current = c.addSeries(HistogramSeries, {
      priceScaleId: 'volume',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false
    })
    c.priceScale('volume').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } })
    c.priceScale('right').applyOptions({ scaleMargins: { top: 0.1, bottom: 0.16 } })
    overlay.current = new Overlay()
    price.current.attachPrimitive(overlay.current)
    c.subscribeCrosshairMove((e) => setHovered(typeof e.time === 'number' ? e.time : null))
    return () => c.remove()
  }, [])

  useEffect(() => {
    const t = THEMES[theme]
    chart.current!.applyOptions({
      layout: { background: { color: t.background }, textColor: t.text },
      grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
      rightPriceScale: { borderColor: t.border },
      timeScale: { borderColor: t.border }
    })
  }, [theme])

  useEffect(() => {
    const last = candles.at(-1)
    // Empty future slots give the time axis dates under the projection.
    const future = last
      ? Array.from({ length: FUTURE_BARS }, (_, i) => ({
          time: stamp(last.time + (i + 1) * tf)
        }))
      : []
    price.current!.setData([...candles.map((c) => ({ ...c, time: stamp(c.time) })), ...future])
    volume.current!.setData(
      candles.map((c) => ({
        time: stamp(c.time),
        value: c.volume,
        color: `${c.close >= c.open ? COLORS.up : COLORS.down}55`
      }))
    )
  }, [candles, tf])

  const anchor = useRef(0)
  anchor.current = focus === null ? candles.length : lowerBound(candles, focus + 1)
  useEffect(() => {
    const bars = Math.max(80, Math.round(host.current!.clientWidth / 9))
    const end = anchor.current + HORIZON + 5
    chart.current!.timeScale().setVisibleLogicalRange({ from: end - bars, to: end })
    chart.current!.priceScale('right').applyOptions({ autoScale: true })
  }, [viewKey])

  useEffect(() => {
    // In replay, follow the last candle once it leaves the visible area.
    const scale = chart.current!.timeScale()
    const range = scale.getVisibleLogicalRange()
    if (range && candles.length - 1 > range.to - 2 && candles.length - 1 < range.to + 5) {
      scale.setVisibleLogicalRange({ from: range.from + 10, to: range.to + 10 })
    }
  }, [candles.length])

  useEffect(() => {
    const manual = [...drawings, ...(draft ? [draft] : [])].flatMap(drawingShapes)
    overlay.current!.update(
      [...shapes, ...manual],
      candles,
      tf,
      theme === 'escuro',
      THEMES[theme].background
    )
  }, [shapes, drawings, draft, candles, tf, theme])

  const locate = (e: PointerEvent<HTMLDivElement>): { x: number; y: number; pt: Pt | null } => {
    const box = e.currentTarget.getBoundingClientRect()
    const [x, y] = [e.clientX - box.left, e.clientY - box.top]
    const t = overlay.current!.timeAt(x)
    const p = overlay.current!.priceAt(y)
    return { x, y, pt: t === null || p === null ? null : { t, p } }
  }
  const press = (e: PointerEvent<HTMLDivElement>): void => {
    const { x, y, pt } = locate(e)
    if (tool === 'erase') {
      const near = drawings
        .map((d) => ({
          id: d.id,
          far: Math.min(...drawingShapes(d).map((s) => overlay.current!.distance(s, { x, y })))
        }))
        .toSorted((a, b) => a.far - b.far)[0]
      if (near && near.far < 14) {
        onErase(near.id)
      }
    } else if (pt && tool !== 'cursor') {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDraft({ id: crypto.randomUUID(), tool, tf, a: pt, b: pt })
    }
  }
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const { pt } = locate(e)
    if (draft && pt) {
      setDraft({ ...draft, a: draft.tool === 'level' ? pt : draft.a, b: pt })
    }
  }
  const release = (): void => {
    if (draft && (draft.tool === 'level' || (draft.a.p !== draft.b.p && draft.a.t !== draft.b.t))) {
      onDraw(draft)
    }
    setDraft(null)
  }

  const shown = candles.find((c) => c.time === hovered) ?? candles.at(-1)
  return (
    <div className="chart">
      <div className="chart-host" ref={host} />
      {tool !== 'cursor' && (
        <div
          className="draw-layer"
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={() => setDraft(null)}
        />
      )}
      {shown && (
        <div className="legend">
          <span>{formatTime(shown.time)} UTC</span>
          <span>A {formatPrice(shown.open)}</span>
          <span>Máx {formatPrice(shown.high)}</span>
          <span>Mín {formatPrice(shown.low)}</span>
          <span className={shown.close >= shown.open ? 'up' : 'down'}>
            F {formatPrice(shown.close)}
          </span>
        </div>
      )}
    </div>
  )
}
