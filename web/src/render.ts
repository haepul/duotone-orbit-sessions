import type { Application, Graphics, Sprite } from 'pixi.js'
import {
  ease,
  sampleFreeRoam,
  samplePlanets,
  sampleScene,
  sampleTrack,
  type Planet,
  type BackgroundStyle,
  type Timeline,
} from './chart'
import { drawField, planetArt } from './stage-art'
import { CameraSystem, followTrack, previewFloor, tileOutline, type Point } from './track-geometry'
import { VisualSampler } from './visuals'
import { Compositor } from './compositor'

type PlanetKind = 'fire' | 'ice' | 'extra'
type Quality = 'low' | 'auto' | 'high'
export interface StageView {
  state: string
  currentIndex: number
  visualTime: number
  judgmentIndex?: number
  lastErrorMs?: number | null
  judgment?: string | null
  judgments?: number
}
type Shape = { kind: 'face' | 'line'; points: Point[]; color: number; alpha: number; width: number }
type Orb = { at: Point; size: number; kind: PlanetKind }
type TrailFrame = { time: number; index: number; planets: Planet[] }
type TrailPoint = Point & { strength: number }
const ink: Record<PlanetKind, number> = { fire: 0xff514e, ice: 0x419dff, extra: 0xc796ff }
const TAU = Math.PI * 2
const radians = Math.PI / 180
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const p = (x: number, y: number): Point => ({ x, y })
const shift = (a: Point, b: Point, k: number) => p(a.x + b.x * k, a.y + b.y * k)
function parseColor(value: string, fallback: number) {
  let v = value?.replace(/^#/, '')
  if (v && /^[0-9a-f]{3}$/i.test(v))
    v = v
      .split('')
      .map((c) => c + c)
      .join('')
  if (!v || !/^[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(v)) return fallback
  return parseInt(v.slice(0, 6), 16)
}
function mix(a: number, b: number, t: number) {
  const channel = (n: number) => Math.round(((a >>> n) & 255) * (1 - t) + ((b >>> n) & 255) * t)
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}
const cssColor = (c: number) => '#' + c.toString(16).padStart(6, '0')
function canvas(parent: HTMLElement, label?: string) {
  const element = document.createElement('canvas')
  element.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none'
  if (label) {
    element.setAttribute('aria-label', label)
    element.setAttribute('role', 'img')
  } else element.setAttribute('aria-hidden', 'true')
  parent.prepend(element)
  return element
}

class EffectSystem {
  private shapes: Shape[] = []
  get commands() {
    return this.shapes
  }
  clear() {
    this.shapes.length = 0
  }
  face(points: Point[], color: number, alpha = 1) {
    this.shapes.push({ kind: 'face', points, color, alpha, width: 0 })
  }
  line(points: Point[], color: number, width = 1, alpha = 1) {
    this.shapes.push({ kind: 'line', points, color, width, alpha })
  }
  burst(center: Point, t: number, unit: number, bad: boolean) {
    if (t < 0 || t > 0.4) return
    const f = t / 0.4
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 + 0.3
      const dir = p(Math.cos(a), Math.sin(a))
      this.line(
        [shift(center, dir, unit * (0.28 + f * 0.46)), shift(center, dir, unit * (0.37 + f * 0.47))],
        bad ? 0xff897a : 0xcafff2,
        1.4,
        1 - f,
      )
    }
  }
}

class PerformanceManager {
  quality: Quality = 'auto'
  private slow = 0
  private last = 0
  autoLow = false
  get light() {
    return this.quality === 'low' || (this.quality === 'auto' && this.autoLow)
  }
  get dpr() {
    return this.light ? 1 : Math.min(2, window.devicePixelRatio || 1)
  }
  measure(now: number) {
    const dt = now - this.last
    this.last = now
    if (this.quality !== 'auto' || this.autoLow || dt > 120) return false
    this.slow = clamp(this.slow + (dt > 25 ? 1 : -0.6), 0, 100)
    if (this.slow < 48) return false
    this.autoLow = true
    return true
  }
}

interface DrawTile extends Point {
  scale: number
  opacity: number
  rotation: number
  color: string
  markers: string[]
}
type Scene = {
  x: number
  y: number
  zoom: number
  rotation: number
  planetScale: number
  background: string
  flashColor: string
  flashOpacity: number
  shake: number
  cameraMode?: string
  cameraFloor?: number
  flashBehind?: boolean
  backgroundStyle?: BackgroundStyle
}
const defaultScene: Scene = {
  x: 0,
  y: 0,
  zoom: 1,
  rotation: 0,
  planetScale: 1,
  background: '',
  flashColor: '',
  flashOpacity: 0,
  shake: 0,
}
const defaultView: StageView = { state: 'ready', visualTime: 0, currentIndex: 0 }
const coverPath: number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 45, 45, 0, 0, 0, 0, -45, -45, 0, 0, 0, 0, 0, 0,
]
const coverTiles: DrawTile[] = []
for (let i = 0; i < coverPath.length; i++) {
  const last = coverTiles[i - 1],
    angle = coverPath[i] * radians
  coverTiles.push({
    x: last ? last.x + Math.cos(angle) : 0,
    y: last ? last.y - Math.sin(angle) : 0,
    color: '',
    scale: 1,
    opacity: 1,
    rotation: 0,
    markers: [],
  })
}

export class StageRenderer {
  private readonly backdrop: HTMLCanvasElement
  private readonly foreground: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly observer: ResizeObserver
  private readonly effects = new EffectSystem()
  private readonly performance = new PerformanceManager()
  private readonly art: Record<PlanetKind, HTMLCanvasElement> = {
    fire: planetArt('fire'),
    ice: planetArt('ice'),
    extra: planetArt('extra'),
  }
  private orbs: Orb[] = []
  private trail: TrailFrame[] = []
  private labels: { time: number; floor: number; element: HTMLSpanElement }[] = []
  private chart?: Timeline
  private previewIndex = previewFloor(coverTiles)
  private visual?: VisualSampler
  private compositor: Compositor
  private backdropColor = ''
  private view: StageView = defaultView
  private w = 1
  private h = 1
  private dirty = true
  private closed = false
  private lastDraw = 0
  private lastJudgment = -1
  private hitTime = -10
  private gl?: {
    app: Application
    graphic: Graphics
    sprites: Record<PlanetKind, Sprite>
    canvas: HTMLCanvasElement
  }
  constructor(private readonly host: HTMLElement) {
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative'
    this.foreground = canvas(host)
    this.backdrop = canvas(host, '평면 타일과 두 행성의 리듬 트랙')
    this.compositor = new Compositor(host, () => {
      this.dirty = true
      this.paint()
    })
    this.ctx = this.foreground.getContext('2d')!
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
    this.resize()
    void this.initWebGL()
  }
  private async initWebGL() {
    let app: Application | undefined
    try {
      // A lightweight 2D scene is already visible while the GL pipeline starts.
      const pixi = await import('pixi.js')
      if (this.closed || !pixi.isWebGLSupported()) return
      app = new pixi.Application()
      await app.init({
        preference: 'webgl',
        autoStart: false,
        backgroundAlpha: 0,
        antialias: true,
        eventMode: 'none',
        width: this.w,
        height: this.h,
        resolution: this.performance.dpr,
        autoDensity: true,
        powerPreference: 'low-power',
      })
      if (this.closed) {
        app.destroy(true, { children: true })
        return
      }
      const graphic = new pixi.Graphics()
      app.stage.addChild(graphic)
      const sprites = {} as Record<PlanetKind, Sprite>
      for (const kind of ['fire', 'ice', 'extra'] as const) {
        const sprite = pixi.Sprite.from(this.art[kind])
        sprite.anchor.set(0.5)
        app.stage.addChild(sprite)
        sprites[kind] = sprite
      }
      const surface = app.canvas as HTMLCanvasElement
      surface.style.cssText = this.foreground.style.cssText
      surface.setAttribute('aria-hidden', 'true')
      surface.addEventListener('webglcontextlost', () => {
        surface.style.display = 'none'
        this.foreground.style.display = 'block'
        this.dirty = true
        this.paint()
      })
      surface.addEventListener('webglcontextrestored', () => {
        surface.style.display = 'block'
        this.foreground.style.display = 'none'
        this.dirty = true
        this.paint()
      })
      this.foreground.after(surface)
      this.gl = { app, graphic, sprites, canvas: surface }
      this.foreground.style.display = 'none'
      this.dirty = true
      this.paint()
    } catch {
      if (app?.renderer) app.destroy(true, { children: true })
      this.gl = undefined
      this.foreground.style.display = 'block'
    }
  }
  setChart(chart: Timeline) {
    this.clearMotion()
    this.chart = chart
    this.previewIndex = previewFloor(chart.tiles)
    this.visual = new VisualSampler(chart, ease)
    this.compositor.reset()
    this.view = defaultView
    this.hitTime = -10
    this.lastJudgment = -1
    this.dirty = true
    this.paint()
  }
  setView(view: StageView) {
    const old = this.view
    this.view = view
    if ((view.state === 'ready' && old.state !== 'ready') ||
        view.visualTime < old.visualTime - .01 || view.currentIndex < old.currentIndex ||
        (view.state === 'countdown' && old.state !== 'countdown' && old.state !== 'paused'))
      this.clearMotion()
    if (
      view.state === 'playing' &&
      view.judgments !== undefined &&
      this.lastJudgment >= 0 &&
      view.judgments > this.lastJudgment
    ) {
      this.hitTime = view.visualTime
      if (view.judgment) {
        const element = document.createElement('span')
        element.className = 'landing-label'
        element.dataset.grade = view.judgment === 'Perfect' ? 'perfect' : view.judgment.includes('Perfect') ? 'close' : 'off'
        element.setAttribute('aria-hidden', 'true')
        element.textContent = view.judgment
        if (view.lastErrorMs != null && view.judgment !== 'Perfect') {
          element.textContent += ' ' + (view.lastErrorMs > 0 ? '+' : '') + Math.round(view.lastErrorMs) + ' ms'
        }
        this.host.append(element)
        this.labels.push({ time: view.visualTime, floor: view.judgmentIndex ?? view.currentIndex, element })
        if (this.labels.length > 5) this.labels.shift()!.element.remove()
      }
    }
    this.lastJudgment = view.judgments ?? 0
    if (view.state === 'ready') this.hitTime = -10
    if (
      view.state === old.state &&
      !this.dirty &&
      (view.state === 'ready' || view.visualTime === old.visualTime)
    )
      return
    const now = performance.now()
    if (view.state === 'playing' && this.performance.measure(now)) this.resize()
    if (view.state === old.state && this.performance.light && now - this.lastDraw < 30 && !this.dirty)
      return
    this.paint()
  }
  setQuality(quality: Quality) {
    if (this.performance.quality === quality) return
    this.performance.quality = quality
    this.resize()
  }
  setAssets(assets?: Record<string, Blob>) {
    this.compositor.setAssets(assets)
  }
  private resize() {
    this.w = Math.max(1, this.host.clientWidth)
    this.h = Math.max(1, this.host.clientHeight)
    const ratio = this.performance.dpr
    for (const surface of [this.foreground, this.backdrop]) {
      surface.width = Math.ceil(this.w * ratio)
      surface.height = Math.ceil(this.h * ratio)
    }
    const bg = this.backdrop.getContext('2d')!
    bg.setTransform(ratio, 0, 0, ratio, 0, 0)
    drawField(bg, this.w, this.h, !this.performance.light)
    this.backdropColor = ''
    this.compositor.reset()
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    if (this.gl) {
      this.gl.app.renderer.resolution = ratio
      this.gl.app.renderer.resize(this.w, this.h)
    }
    this.dirty = true
    this.paint()
  }
  private paint() {
    if (this.closed || !this.w || !this.h) return
    this.lastDraw = performance.now()
    this.dirty = false
    const { chart, view, w, h } = this
    const preview = !chart || view.state === 'ready' || view.state === 'loading'
    const count = chart?.tiles.length ?? coverTiles.length
    if (!count) return
    // Imported charts with an authored intro retain their initial camera and background.
    const previewBend = preview && !chart?.settings.bgImage && !chart?.settings.relativeTo
    const index = clamp(previewBend ? this.previewIndex : view.currentIndex, 0, count - 1)
    const floor = chart?.tiles[index] ?? coverTiles[index]
    const next = chart?.tiles[Math.min(index + 1, count - 1)]
    const time = previewBend && chart && next
      ? chart.tiles[index].time + (next.time - chart.tiles[index].time) * .32
      : Math.max(-3600, view.visualTime || 0)
    const scene: Scene = chart ? sampleScene(chart, time) : defaultScene
    const beat = this.visual?.beat(time) ?? 0
    const post = this.visual?.sample(time, beat)
    const unit = (previewBend ? Math.min(h / 5.8, w / 8) : h / 10) / clamp(scene.zoom, .01, 1000)
    let focus = p(floor.x, floor.y)
    if (chart && !preview && scene.cameraMode === 'Player' && !next?.free)
      focus = followTrack(chart.tiles, index, time)
    if (scene.cameraMode === 'Tile' && chart)
      focus = chart.tiles[chart.floorIndex[scene.cameraFloor ?? 0]] ?? chart.tiles[0]
    const cameraPos =
      scene.cameraMode === 'Global' ? p(scene.x, scene.y) : p(focus.x + scene.x, focus.y + scene.y)
    const shake = Math.min(12, Math.abs(scene.shake) * 6)
    const origin = p(w * (previewBend ? .39 : .5) + Math.sin(time * 79) * shake,
      h * (previewBend ? .61 : .5) + Math.sin(time * 107) * shake)
    const camera = new CameraSystem(cameraPos, origin, unit, scene.rotation * radians)
    const drawTile = (i: number): DrawTile => {
      if (!chart) return coverTiles[i]
      const sampled = sampleTrack(chart, i, time)
      const anim = this.visual?.tile(i, time, beat)
      return {
        x: sampled.x + (anim?.x ?? 0),
        y: sampled.y + (anim?.y ?? 0),
        scale: sampled.scale * (anim?.scale ?? 1),
        opacity: sampled.opacity * (anim?.opacity ?? 1),
        rotation: sampled.rotation,
        color: sampled.color,
        markers:
          anim?.icon !== undefined ? (anim.icon === 'None' ? [] : [anim.icon]) : chart.tiles[i].markers,
      }
    }
    const fx = this.effects
    fx.clear()
    this.orbs = []
    const bgColor = scene.background
    if (this.compositor.background(this.backdrop, bgColor, scene.backgroundStyle, camera, w, h))
      this.backdropColor = 'image'
    else if (bgColor !== this.backdropColor) {
      const bg = this.backdrop.getContext('2d')!
      if (bgColor) {
        bg.fillStyle = bgColor
        bg.fillRect(0, 0, w, h)
      } else drawField(bg, w, h, !this.performance.light)
      this.backdropColor = bgColor
    }
    const behind = this.performance.light ? 14 : 24,
      ahead = this.performance.light ? 30 : 54
    const start = Math.max(0, index - behind),
      end = Math.min(count - 1, index + ahead)
    const route = chart?.tiles ?? coverTiles
    for (let i = start; i <= end; i++) {
      const tile = drawTile(i), screen = camera.project(tile)
      if (
        tile.opacity < 0.005 ||
        screen.x < -unit * 2 ||
        screen.x > w + unit * 2 ||
        screen.y < -unit * 2 ||
        screen.y > h + unit * 2
      )
        continue
      const lit = !preview && i <= index && index > 0
      const since = chart ? Math.max(0, time - chart.tiles[i].time) : 0
      this.tile(camera, tile, route[i], route[i - 1], route[i + 1], lit ? .72 + .24 * Math.exp(-since * 3.5) : 0)
    }
    const cells = chart ? sampleFreeRoam(chart, index, time) : undefined
    if (cells)
      for (const cell of cells) {
        if (cell.kind === 'empty') continue
        const size = 0.4 * (chart!.tiles[index + 1]?.radius ?? 1)
        const corners = [p(-size, -size), p(size, -size), p(size, size), p(-size, size)].map((d) =>
          camera.project(p(cell.x + d.x, cell.y + d.y)),
        )
        fx.face(corners, cell.kind === 'twirl' ? 0xd2a1ce : 0x9f87ba, 0.85)
        fx.line([...corners, corners[0]], 0xe5cfec, 1, 0.92)
      }
    const planets = chart
      ? samplePlanets(chart, index, time)
      : [
          { x: floor.x, y: floor.y, color: 'fire' as const, fixed: true },
          { x: floor.x - 0.49, y: floor.y - 0.87, color: 'ice' as const, fixed: false },
        ]
    const fixed = planets.find((planet) => planet.fixed) ?? planets[0]
    const moving = planets.find((planet) => !planet.fixed)
    const projectPlanet = (pt: Point) => camera.project(pt)
    if (fixed && moving) {
      const orbit = Math.hypot(moving.x - fixed.x, moving.y - fixed.y)
      const point = (angle: number) =>
        projectPlanet(p(fixed.x + Math.cos(angle) * orbit, fixed.y + Math.sin(angle) * orbit))
      const steps = 24
      for (let i = 0; i < steps; i++) {
        const angle = (i * TAU) / steps
        fx.line([point(angle), point(angle + (TAU / steps) * 0.48)], ink[fixed.color], clamp(unit * .034, 1, 2.6), .60)
      }
    }
    const size = unit * .47 * clamp(scene.planetScale, .1, 6)
    if (!preview) {
      this.drawTrails(camera, time, index, planets, size, clamp(30 / (next?.bpm || 120), .09, .36))
      this.drawLabels(camera, time, drawTile)
    }
    for (const planet of planets) {
      const at = projectPlanet(planet)
      this.orbs.push({
        at,
        kind: planet.color,
        size,
      })
    }
    if (fixed && !preview && /Miss|Too|Overload/.test(view.judgment ?? ''))
      fx.burst(
        projectPlanet(fixed),
        time - this.hitTime,
        unit,
        /Miss|Too|Late$/.test(view.judgment ?? ''),
      )
    this.present()
    this.compositor.draw(
      this.backdrop,
      this.gl && this.gl.canvas.style.display !== 'none' ? this.gl.canvas : this.foreground,
      post,
      camera,
      time,
      w,
      h,
      scene.flashColor,
      clamp(scene.flashOpacity, 0, 1),
      scene.flashBehind ?? false,
      this.performance.light,
    )
  }
  private tile(
    camera: CameraSystem,
    tile: DrawTile,
    logical: Point,
    before: Point | undefined,
    after: Point | undefined,
    light: number,
  ) {
    const scale = clamp(tile.scale, 0.02, 20), rot = tile.rotation * radians
    const c = Math.cos(rot), s = Math.sin(rot)
    const top = tileOutline(logical, before, after).map((vertex) => {
      const x = (vertex.x - logical.x) * scale, y = (vertex.y - logical.y) * scale
      return camera.project(p(tile.x + x * c - y * s, tile.y + x * s + y * c))
    })
    const alpha = clamp(tile.opacity, 0, 1)
    const base = parseColor(tile.color, 0xc8bddb)
    const color = mix(base, 0xffffff, light)
    const fx = this.effects
    if (light) {
      // Outer edges carry the glow along the route without a halo at every tile seam.
      const half = top.length / 2
      for (const edge of [top.slice(0, half), top.slice(half)]) {
        if (!this.performance.light) {
          fx.line(edge, color, camera.unit * .90, alpha * light * .045)
          fx.line(edge, color, camera.unit * .60, alpha * light * .085)
        }
        fx.line(edge, color, camera.unit * .36, alpha * light * .14)
        fx.line(edge, color, camera.unit * .17, alpha * light * .20)
      }
    }
    fx.face(top, color, alpha)
    fx.line([...top, top[0]], mix(color, 0x262330, .36 - light * .23), clamp(camera.unit * .021, .7, 1.7), alpha)
    const mid = camera.project(tile)
    const marker = tile.markers?.[0]
    if (marker) {
      const inset = Math.max(3, camera.unit * 0.084)
      if (marker === 'Checkpoint') {
        fx.line(
          [
            p(mid.x - inset * 0.4, mid.y + inset),
            p(mid.x - inset * 0.4, mid.y - inset * 1.4),
            p(mid.x + inset, mid.y - inset * 0.9),
            p(mid.x - inset * 0.4, mid.y - inset * 0.25),
          ],
          0x493657,
          1.5,
          alpha,
        )
      } else if (['SetSpeed', 'SpeedUp', 'SpeedDown'].includes(marker)) {
        const d = marker === 'SpeedDown' ? -1 : 1
        for (let j = -1; j <= 0; j++)
          fx.line(
            [
              p(mid.x + j * inset * d, mid.y - inset * 0.6),
              p(mid.x + (j + 0.7) * inset * d, mid.y),
              p(mid.x + j * inset * d, mid.y + inset * 0.6),
            ],
            0x493657,
            1.6,
            alpha,
          )
      } else if (marker === 'Hold') {
        for (const d of [-0.4, 0.4])
          fx.line(
            [p(mid.x + inset * d, mid.y - inset * 0.75), p(mid.x + inset * d, mid.y + inset * 0.75)],
            0x493657,
            2,
            alpha,
          )
      } else if (marker === 'MultiPlanet') {
        for (let i = 0; i < 3; i++) {
          const x = mid.x + Math.cos((i * TAU) / 3) * inset * 0.65,
            y = mid.y + Math.sin((i * TAU) / 3) * inset * 0.65
          fx.face([p(x, y - 2), p(x + 2, y), p(x, y + 2), p(x - 2, y)], 0x493657, alpha)
        }
      } else {
        const points = Array.from({ length: 15 }, (_, j) => {
          const a = j * 0.39,
            rad = marker === 'Twirl' ? inset * (1 - j / 20) : inset
          return p(mid.x + Math.cos(a) * rad, mid.y + Math.sin(a) * rad * 0.72)
        })
        fx.line(points, 0x493657, 1.5, alpha)
      }
    }
  }
  private clearMotion() {
    this.trail.length = 0
    for (const label of this.labels) label.element.remove()
    this.labels.length = 0
    this.hitTime = -Infinity
  }
  private drawLabels(camera: CameraSystem, time: number, drawTile: (i: number) => Point) {
    this.labels = this.labels.filter(({ time: start, floor, element }) => {
      const age = (time - start) / .56
      if (age < 0 || age >= 1) {
        element.remove()
        return false
      }
      const at = camera.project(drawTile(floor))
      element.style.left = at.x + 'px'
      element.style.top = at.y - camera.unit * (.82 + age * .42) + 'px'
      element.style.opacity = String(Math.min(1, (1 - age) * 2.2))
      return true
    })
  }
  private drawTrails(camera: CameraSystem, time: number, index: number, planets: Planet[], size: number, life: number) {
    // Keep the two colors in world space so the previous arc survives the pivot swap.
    const last = this.trail.at(-1)
    if (last && (time < last.time || time - last.time > life || index < last.index || index > last.index + 1)) {
      this.trail.length = 0
    } else if (last && this.chart && index === last.index && !this.chart.tiles[index + 1]?.free) {
      // Sample the swept arc between displayed frames. Do not interpolate across a tap or a teleport.
      const delta = time - last.time
      const bpm = this.chart.tiles[index + 1]?.bpm ?? this.chart.bpm
      const pieces = Math.min(8, Math.ceil(delta * bpm / 4))
      for (let i = 1; i < pieces; i++) {
        const t = last.time + delta * i / pieces
        this.trail.push({ time: t, index, planets: samplePlanets(this.chart, index, t) })
      }
    }
    if (!this.trail.length || time > this.trail.at(-1)!.time + .003)
      this.trail.push({ time, index, planets })
    while (this.trail.length && this.trail[0].time < time - life) this.trail.shift()
    for (const planet of planets) {
      let path: TrailPoint[] = []
      for (const frame of this.trail) {
        const body = frame.planets.find(body => body.color === planet.color)
        const at = body && camera.project(body)
        const previous = path.at(-1)
        const distance = previous && at ? Math.hypot(at.x - previous.x, at.y - previous.y) : 0
        if (!at || distance > camera.unit * 1.25) {
          this.ribbon(path, size, ink[planet.color])
          path = []
        }
        if (!at || (path.length && distance < .03)) continue
        const strength = clamp(1 - (time - frame.time) / life, 0, 1)
        path.push({ ...at, strength })
      }
      this.ribbon(path, size, ink[planet.color])
    }
  }
  private ribbon(path: TrailPoint[], size: number, color: number) {
    if (path.length < 2) return
    const left: Point[] = [], right: Point[] = []
    for (let i = 0; i < path.length; i++) {
      const before = path[Math.max(0, i - 1)], after = path[Math.min(path.length - 1, i + 1)]
      const dx = after.x - before.x, dy = after.y - before.y
      const scale = size * .47 * Math.sqrt(path[i].strength) / Math.max(.01, Math.hypot(dx, dy))
      left.push(p(path[i].x - dy * scale, path[i].y + dx * scale))
      right.push(p(path[i].x + dy * scale, path[i].y - dx * scale))
    }
    // Fade the old end independently of the solid, round head of the planet.
    const bands = Math.min(this.performance.light ? 3 : 6, path.length - 1)
    for (let band = 0; band < bands; band++) {
      const first = Math.floor((path.length - 1) * band / bands)
      const end = Math.floor((path.length - 1) * (band + 1) / bands)
      const strength = (path[first].strength + path[end].strength) / 2
      this.effects.face([...left.slice(first, end + 1), ...right.slice(first, end + 1).reverse()], color, .20 + .76 * strength)
    }
  }
  private present() {
    const gl = this.gl
    if (gl && gl.canvas.style.display !== 'none') {
      const g = gl.graphic.clear()
      for (const item of this.effects.commands) {
        const pts = item.points
        g.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y)
        if (item.kind === 'face') g.closePath().fill({ color: item.color, alpha: item.alpha })
        else g.stroke({ color: item.color, width: item.width, alpha: item.alpha })
      }
      Object.values(gl.sprites).forEach((sprite) => {
        sprite.visible = false
      })
      for (const orb of this.orbs) {
        const sprite = gl.sprites[orb.kind]
        sprite.visible = true
        sprite.position.set(orb.at.x, orb.at.y)
        sprite.width = sprite.height = orb.size
      }
      gl.app.render()
      return
    }
    const c = this.ctx
    c.clearRect(0, 0, this.w, this.h)
    c.lineJoin = 'round'
    for (const item of this.effects.commands) {
      c.beginPath()
      item.points.forEach((pt, i) => (i ? c.lineTo(pt.x, pt.y) : c.moveTo(pt.x, pt.y)))
      c.globalAlpha = item.alpha
      if (item.kind === 'face') {
        c.closePath()
        c.fillStyle = cssColor(item.color)
        c.fill()
      } else {
        c.lineWidth = item.width
        c.strokeStyle = cssColor(item.color)
        c.stroke()
      }
    }
    c.globalAlpha = 1
    for (const orb of this.orbs)
      c.drawImage(
        this.art[orb.kind],
        orb.at.x - orb.size / 2,
        orb.at.y - orb.size / 2,
        orb.size,
        orb.size,
      )
  }
  destroy() {
    this.clearMotion()
    this.closed = true
    this.observer.disconnect()
    this.compositor.close()
    this.gl?.app.destroy(true, { children: true, texture: true, textureSource: true })
    this.backdrop.remove()
    this.foreground.remove()
  }
}
