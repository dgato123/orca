import type {
  AutoscaleInfo,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time
} from 'lightweight-charts'
import { lowerBound, type Candle } from '../engine/candles.ts'
import type { Pt, Shape } from './shapes.ts'

type Attached = SeriesAttachedParameter<Time>
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Logical is a nominal brand over number.
const position = (n: number): Logical => n as Logical

type XY = { x: number; y: number }

/** Draws every analysis, projection and manual drawing on the price pane. */
export class Overlay implements ISeriesPrimitive<Time> {
  private chart: Attached['chart'] | null = null
  private series: Attached['series'] | null = null
  private redraw = (): void => {}
  private shapes: Shape[] = []
  private candles: Candle[] = []
  private tf = 60
  private dark = false
  private halo = '#fff'
  private readonly views: IPrimitivePaneView[]

  constructor() {
    this.views = [
      {
        renderer: () => ({
          draw: (target) =>
            target.useMediaCoordinateSpace(({ context, mediaSize }) =>
              this.draw(context, mediaSize.width, mediaSize.height)
            )
        })
      }
    ]
  }

  attached({ chart, series, requestUpdate }: Attached): void {
    this.chart = chart
    this.series = series
    this.redraw = requestUpdate
  }
  detached(): void {
    this.chart = null
    this.series = null
  }
  paneViews(): readonly IPrimitivePaneView[] {
    return this.views
  }

  update(shapes: Shape[], candles: Candle[], tf: number, dark: boolean, halo: string): void {
    this.shapes = shapes
    this.candles = candles
    this.tf = tf
    this.dark = dark
    this.halo = halo
    this.redraw()
  }

  autoscaleInfo(from: Logical, to: Logical): AutoscaleInfo | null {
    const prices = this.shapes
      .filter((s) => s.fit)
      .flatMap((s) => {
        const xs = s.pts.map((p) => this.logical(p, s))
        return Math.max(...xs) >= from && Math.min(...xs) <= to ? s.pts.map((p) => p.p) : []
      })
    return prices.length
      ? { priceRange: { minValue: Math.min(...prices), maxValue: Math.max(...prices) } }
      : null
  }

  private logical({ t, bars }: Pt, shape: Shape): number {
    const { candles, tf } = this
    const last = candles.at(-1)
    if (!last) {
      return 0
    }
    const base =
      t > last.time
        ? candles.length - 1 + (t - last.time) / tf
        : t < candles[0].time
          ? (t - candles[0].time) / tf
          : // The candle containing `t`, so shapes keep their place on a higher timeframe.
            lowerBound(candles, t + 1) - 1
    return base + ((bars ?? 0) * (shape.tf ?? tf)) / tf
  }

  timeAt(x: number): number | null {
    const logical = this.chart?.timeScale().coordinateToLogical(x)
    const last = this.candles.length - 1
    if (logical === null || logical === undefined || last < 0) {
      return null
    }
    const i = Math.max(0, Math.round(logical))
    return i <= last ? this.candles[i].time : this.candles[last].time + (i - last) * this.tf
  }
  priceAt(y: number): number | null {
    return this.series?.coordinateToPrice(y) ?? null
  }

  /** Distance in pixels from a point to a shape. */
  distance(shape: Shape, at: XY): number {
    const pts = this.project(shape)
    if (!pts) {
      return Infinity
    }
    if (shape.kind === 'level') {
      return Math.abs(at.y - pts[0].y)
    }
    if (shape.kind === 'rect') {
      const [a, b] = pts
      const dx = Math.max(Math.min(a.x, b.x) - at.x, 0, at.x - Math.max(a.x, b.x))
      const dy = Math.max(Math.min(a.y, b.y) - at.y, 0, at.y - Math.max(a.y, b.y))
      return Math.hypot(dx, dy)
    }
    let best = Infinity
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1
      const f = ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / length
      const k = Math.max(0, Math.min(1, f))
      best = Math.min(best, Math.hypot(a.x + k * (b.x - a.x) - at.x, a.y + k * (b.y - a.y) - at.y))
    }
    return best
  }

  /** The library only converts whole positions, so fractions are interpolated. */
  private xOf(logical: number): number | null {
    const scale = this.chart?.timeScale()
    const whole = Math.floor(logical)
    const a = scale?.logicalToCoordinate(position(whole)) ?? null
    const b = scale?.logicalToCoordinate(position(whole + 1)) ?? null
    return a === null || b === null ? null : a + (b - a) * (logical - whole)
  }

  private project(shape: Shape): XY[] | null {
    const out: XY[] = []
    for (const p of shape.pts) {
      const x = this.xOf(this.logical(p, shape))
      const y = this.series?.priceToCoordinate(p.p)
      if (x === null || y === null || y === undefined) {
        return null
      }
      out.push({ x, y })
    }
    return out
  }

  private draw(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const texts: { text: string; x: number; y: number; color: string; align: CanvasTextAlign }[] =
      []
    for (const shape of this.shapes) {
      const pts = this.project(shape)
      if (!pts) {
        continue
      }
      const [a, b = a] = pts
      ctx.save()
      ctx.strokeStyle = this.tint(shape.color)
      ctx.fillStyle = this.tint(shape.color)
      ctx.lineWidth = shape.width ?? 1
      ctx.lineJoin = 'round'
      ctx.setLineDash(shape.dashed ? [7, 5] : [])
      if (shape.kind === 'projection') {
        ctx.globalAlpha = 0.07
        ctx.fillRect(a.x, 0, width - a.x, height)
        ctx.globalAlpha = 0.8
        ctx.setLineDash([3, 4])
        ctx.beginPath()
        ctx.moveTo(a.x, 0)
        ctx.lineTo(a.x, height)
        ctx.stroke()
        texts.push({
          text: 'Projeção hipotética →',
          x: a.x + 6,
          y: height - 12,
          color: shape.color,
          align: 'left'
        })
      } else if (shape.kind === 'rect') {
        ctx.globalAlpha = shape.fill ?? 0
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        ctx.globalAlpha = 0.45
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
        if (shape.label && Math.max(a.x, b.x) > 0) {
          const x = Math.max(4, Math.min(a.x, b.x) + 4)
          texts.push({
            text: shape.label,
            x,
            y: (a.y + b.y) / 2,
            color: shape.color,
            align: 'left'
          })
        }
      } else if (shape.kind === 'level') {
        const x = Math.max(0, a.x)
        ctx.beginPath()
        ctx.moveTo(x, a.y)
        ctx.lineTo(width, a.y)
        ctx.stroke()
        if (shape.label) {
          texts.push({ text: shape.label, x: x + 4, y: a.y - 8, color: shape.color, align: 'left' })
        }
      } else {
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        for (const p of pts.slice(1)) {
          ctx.lineTo(p.x, p.y)
        }
        ctx.stroke()
        if (shape.arrow) {
          this.arrow(ctx, pts.at(-2)!, pts.at(-1)!)
        }
        if (shape.label) {
          const right = Math.min(width - 4, Math.max(a.x, b.x) - 4)
          texts.push({
            text: shape.label,
            x: right,
            y: b.y - 7,
            color: shape.color,
            align: 'right'
          })
        }
        shape.labels?.forEach((text, i) => {
          if (text) {
            const above = i > 0 && pts[i].y < pts[i - 1].y
            texts.push({
              text,
              x: pts[i].x,
              y: pts[i].y + (above ? -10 : 12),
              color: shape.color,
              align: 'center'
            })
          }
        })
      }
      ctx.restore()
    }
    this.write(ctx, texts, width)
  }

  /** Lightened on the dark background to keep labels readable. */
  private tint(color: string): string {
    return this.dark ? `color-mix(in srgb, ${color}, white 40%)` : color
  }

  private arrow(ctx: CanvasRenderingContext2D, from: XY, to: XY): void {
    const angle = Math.atan2(to.y - from.y, to.x - from.x)
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(to.x + 4 * Math.cos(angle), to.y + 4 * Math.sin(angle))
    for (const side of [-0.45, 0.45]) {
      ctx.lineTo(to.x - 11 * Math.cos(angle + side), to.y - 11 * Math.sin(angle + side))
    }
    ctx.fill()
  }

  /** Price labels (right-aligned) go first; one that finds no room near its place is left out. */
  private write(
    ctx: CanvasRenderingContext2D,
    texts: { text: string; x: number; y: number; color: string; align: CanvasTextAlign }[],
    width: number
  ): void {
    const ordered = texts
      .toReversed()
      .toSorted((a, b) => +(b.align === 'right') - +(a.align === 'right'))
    const placed: { l: number; r: number; y: number }[] = []
    ctx.save()
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.strokeStyle = this.halo
    for (const { text, x, y: wanted, color, align } of ordered) {
      if (x < 0 || x > width) {
        continue
      }
      const w = ctx.measureText(text).width
      const wantedLeft = align === 'left' ? x : align === 'right' ? x - w : x - w / 2
      const l = Math.max(2, Math.min(width - w - 2, wantedLeft))
      const y = [0, 13, -13]
        .map((shift) => wanted + shift)
        .find((at) => !placed.some((p) => l < p.r && l + w > p.l && Math.abs(p.y - at) < 13))
      if (y === undefined) {
        continue
      }
      placed.push({ l, r: l + w, y })
      ctx.textAlign = 'left'
      ctx.strokeText(text, l, y)
      ctx.fillStyle = this.tint(color)
      ctx.fillText(text, l, y)
    }
    ctx.restore()
  }
}
