import type { ChartAction, Timeline, VisualEvent } from './chart'

const off = (v: unknown) => v === false || v === 'Disabled' || v === 'False'
const yes = (v: unknown) => v === true || v === 'Enabled' || v === 'True'
const n = (value: unknown, fallback: number) =>
  value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback
const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const pair = (v: any, d: number): [number, number] =>
  Array.isArray(v) ? [n(v[0], d), n(v[1], d)] : [n(v, d), n(v, d)]
const color = (v: any, d = '#ffffff') =>
  typeof v === 'string' && /^#?[\da-f]{6}([\da-f]{2})?$/i.test(v) ? '#' + v.replace('#', '') : d
const tags = (v: unknown) =>
  String(v ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
const basicFilters: Record<string, string> = {
  Grayscale: 'grayscale',
  Sepia: 'sepia',
  InvertColors: 'invert',
  Invert: 'invert',
  Blur: 'blur',
  GaussianBlur: 'blur',
  BlurGaussian: 'blur',
  BlurBlur: 'blur',
  ColorBrightness: 'brightness',
  ColorHueRotation: 'hue-rotate',
}
const animations = ['None', 'Fade', 'Grow', 'Shrink', 'SlideLeft', 'SlideRight', 'MoveUp', 'MoveDown']
const icons = [
  'None',
  'Twirl',
  'Checkpoint',
  'Hold',
  'MultiPlanet',
  'SetSpeed',
  'SpeedUp',
  'SpeedDown',
  'Midspin',
]
export const visualSupport: Record<string, string> = {
  AnimateTrack: 'Fade·Grow·Shrink 및 이동 애니메이션과 등장·퇴장 박수',
  Bloom: '휘도 기준 소프트 블룸, 강도·색·지속 시간',
  SetFilter: '회색조·세피아·반전·블러 필터와 강도 보간',
  SetFilterAdvanced: '명시된 기본 색상·흐림 필터를 웹 필터로 근사',
  AddDecoration: '로컬 이미지, 위치·회전·크기·불투명도·깊이',
  AddText: '텍스트 장식, 색·위치·크기·회전·깊이',
  MoveDecorations: '태그별 위치·크기·회전·불투명도와 색 변경',
  SetText: '태그에 해당하는 문구 변경',
  SetFloorIcon: '체크포인트·가속·감속·소용돌이·홀드·다중 행성 아이콘',
  ScreenTile: '최대 8×8 반복과 분수 타일링 보간',
  ScreenScroll: '속도 변경을 누적하는 래핑 화면 스크롤',
  HallOfMirrors: '연속 화면 피드백을 이용한 잔상 근사',
}
export function inspectVisual(a: ChartAction): string | undefined {
  const k = a.eventType
  if (k === 'SetFilter' || k === 'SetFilterAdvanced') {
    const name = a.filter ?? a.filterType ?? 'Grayscale'
    if (!Object.hasOwn(basicFilters, name)) return k + ' · ' + name + ' 필터 미지원'
    if (
      k === 'SetFilterAdvanced' ||
      a.plane === 'Background' ||
      n(a.intensity, 100) > 100 ||
      n(a.intensity, 100) < 0
    )
      return k + ' · 기본 전체 화면 필터로 근사'
  }
  if (
    k === 'AnimateTrack' &&
    [a.trackAnimation, a.trackDisappearAnimation].some((v) => v && !animations.includes(v))
  )
    return k + ' · 일부 등장·퇴장 방식 생략'
  if (k === 'SetFloorIcon' && !icons.includes(a.floorIcon ?? 'None'))
    return k + ' · ' + a.floorIcon + ' 아이콘 미지원'
  if (k === 'HallOfMirrors') return k + ' · 합성 잔상으로 근사'
  if (k === 'Bloom') return k + ' · 축소 영상의 밝기와 블러로 근사'
  if (k === 'ScreenTile' && pair(a.tile ?? [a.tileX, a.tileY], 1).some((v) => v > 8 || v < 0.125))
    return k + ' · 화면 타일링 배율 제한'
  if (k === 'AddDecoration' || k === 'AddText' || k === 'MoveDecorations') {
    if (a.relativeTo && !['Tile', 'Global', 'Camera', 'CameraAspect'].includes(a.relativeTo))
      return k + ' · 지원하지 않는 위치 기준을 타일 기준으로 표시'
    if (
      (a.maskingType && a.maskingType !== 'None') ||
      (a.blendMode && a.blendMode !== 'None' && a.blendMode !== 'Normal') ||
      (a.colorType && a.colorType !== 'Single')
    )
      return k + ' · 마스킹·특수 혼합 방식 생략'
    if (a.decorationImage && /\.gif$/i.test(a.decorationImage)) return k + ' · GIF는 정지 이미지로 표시'
    if ((a.font && a.font !== 'Default') || (a.decTextFont && a.decTextFont !== 'Default'))
      return k + ' · 기본 글꼴로 표시'
    if (
      a.pivotOffset?.some((x: number) => x !== 0) ||
      a.parallaxOffset?.some((x: number) => x !== 0) ||
      a.parallax?.some((x: number) => x !== 0)
    )
      return k + ' · 피벗 및 시차 효과 생략'
    if (a.relativeTo === 'CameraAspect' || (a.decTextAnchor && a.decTextAnchor !== 'MiddleCenter'))
      return k + ' · 중앙 정렬로 표시'
  }
  return undefined
}

type Ease = (fraction: number, kind?: string) => number
type Segment = { at: number; end: number; from: number; to: number; ease: string }
type Lanes = Record<string, Segment[]>
function upper<T>(list: T[], t: number, get: (item: T) => number) {
  let l = 0,
    r = list.length
  while (l < r) {
    const m = (l + r) >>> 1
    if (get(list[m]) <= t) l = m + 1
    else r = m
  }
  return l - 1
}
function read(lanes: Lanes, key: string, t: number, base: number, ease: Ease) {
  const list = lanes[key]
  const s = list?.[upper(list, t, (x) => x.at)]
  if (!s) return base
  if (t >= s.end || s.end <= s.at) return s.to
  return s.from + (s.to - s.from) * ease(lim((t - s.at) / (s.end - s.at), 0, 1), s.ease)
}
interface Deco {
  lanes: Lanes
  floor: number
  relative: string
  tags: string[]
  image: string
  text: string
  initialColor: string
  depth: number
  values: Record<string, number>
  labels: { at: number; text: string }[]
  frames: { at: number; image: string }[]
  colors: { at: number; value: string }[]
  smooth: boolean
}
export interface Ornament {
  x: number
  y: number
  camera: boolean
  rotation: number
  sx: number
  sy: number
  image: string
  text: string
  color: string
  opacity: number
  depth: number
  smooth: boolean
}
export interface PostFrame {
  filter: string
  tileX: number
  tileY: number
  scrollX: number
  scrollY: number
  bloom: number
  threshold: number
  bloomColor: string
  mirrors: boolean
  ornaments: Ornament[]
}
export class VisualSampler {
  private readonly scene: Lanes = {}
  private readonly ornaments: Deco[] = []
  private readonly filterNames = new Set<string>()
  private readonly iconMap = new Map<number, { time: number; name: string }[]>()
  private readonly animations: VisualEvent[] = []
  private readonly scrolls: { at: number; dx: number; dy: number; x: number; y: number }[] = []
  private readonly bloomColors: { at: number; value: string }[] = []
  private readonly mirrors: { at: number; on: boolean }[] = []
  constructor(
    private tl: Timeline,
    private ease: Ease,
  ) {
    const add = (e: VisualEvent, key: string, value: number, initial: number, lanes = this.scene) => {
      const from = read(lanes, key, e.beat, initial, ease)
      ;(lanes[key] ??= []).push({
        at: e.beat,
        end: e.endBeat,
        from,
        to: value,
        ease: e.action.ease ?? e.action.easing ?? 'Linear',
      })
    }
    const tagged = new Map<string, Deco[]>()
    for (const { action: a } of tl.events) {
      if (a.eventType !== 'AddDecoration' && a.eventType !== 'AddText') continue
      const xy = pair(a.position, 0),
        sc = pair(a.scale ?? a.decTextScale, 100)
      const d: Deco = {
        floor: a.floor,
        relative: a.relativeTo ?? 'Tile',
        tags: tags(a.tag),
        image: String(a.decorationImage ?? ''),
        text: String(a.decText ?? ''),
        initialColor: color(a.color ?? a.decTextColor),
        depth: n(a.depth ?? a.decTextDepth, 0),
        values: {
          x: xy[0],
          y: xy[1],
          sx: sc[0] / 100,
          sy: sc[1] / 100,
          rotation: n(a.rotation ?? a.decTextAngle, 0),
          opacity: yes(a.visible) || !off(a.visible) ? n(a.opacity, 100) / 100 : 0,
        },
        lanes: {},
          labels: [],
          frames: [],
        colors: [],
        smooth: !off(a.imageSmoothing),
      }
      this.ornaments.push(d)
      for (const tag of d.tags) {
        const group = tagged.get(tag) ?? []
        group.push(d)
        tagged.set(tag, group)
      }
    }
    this.ornaments.sort((a, b) => b.depth - a.depth)
    for (const e of tl.events) {
      const a = e.action,
        k = a.eventType
      if (k === 'MoveDecorations' || k === 'SetText') {
        const targets = new Set(tags(a.tag).flatMap((v) => tagged.get(v) ?? []))
        for (const d of targets) {
          if (k === 'SetText') {
            d.labels.push({ at: e.beat, text: String(a.decText ?? '') })
            continue
          }
          const xy = a.positionOffset,
            sc = a.scale != null ? pair(a.scale, 100) : undefined
          if (xy?.[0] != null) add(e, 'x', d.values.x + n(xy[0], 0), d.values.x, d.lanes)
          if (xy?.[1] != null) add(e, 'y', d.values.y + n(xy[1], 0), d.values.y, d.lanes)
          if (sc) {
            add(e, 'sx', sc[0] / 100, d.values.sx, d.lanes)
            add(e, 'sy', sc[1] / 100, d.values.sy, d.lanes)
          }
          if (a.rotationOffset != null)
            add(e, 'rotation', d.values.rotation + n(a.rotationOffset, 0), d.values.rotation, d.lanes)
          if (a.opacity != null) add(e, 'opacity', n(a.opacity, 100) / 100, d.values.opacity, d.lanes)
          if (a.visible != null)
            add(e, 'opacity', off(a.visible) ? 0 : n(a.opacity, 100) / 100, d.values.opacity, d.lanes)
          if (a.color) d.colors.push({ at: e.beat, value: color(a.color) })
          if (a.decorationImage) d.frames.push({at:e.beat,image:String(a.decorationImage)})
        }
      } else if (k === 'SetFilter' || k === 'SetFilterAdvanced') {
        if (yes(a.disableOthers)) for (const key of this.filterNames) add(e, key, 0, 0)
        const name = a.filter ?? a.filterType ?? 'Grayscale',
          f = Object.hasOwn(basicFilters, name) ? basicFilters[name] : undefined
        if (f) {
          this.filterNames.add(f)
          add(e, f, off(a.enabled) ? 0 : n(a.intensity, 100) / 100, 0)
        }
      } else if (k === 'ScreenTile') {
        const xy = pair(a.tile ?? [a.tileX, a.tileY], 1)
        add(e, 'tileX', lim(xy[0], 0.125, 8), 1)
        add(e, 'tileY', lim(xy[1], 0.125, 8), 1)
      } else if (k === 'ScreenScroll') {
        const xy = pair(a.scroll ?? [a.scrollX, a.scrollY], 0),
          last = this.scrolls.at(-1)
        const elapsed = last ? e.time - last.at : 0
        this.scrolls.push({
          at: e.time,
          dx: xy[0],
          dy: -xy[1],
          x: last ? last.x + last.dx * elapsed : 0,
          y: last ? last.y + last.dy * elapsed : 0,
        })
      } else if (k === 'HallOfMirrors') this.mirrors.push({ at: e.beat, on: !off(a.enabled) })
      else if (k === 'Bloom') {
        add(e, 'bloom', off(a.enabled) ? 0 : n(a.intensity, 100) / 100, 0)
        add(e, 'threshold', n(a.threshold, 50) / 100, 0.5)
        this.bloomColors.push({ at: e.beat, value: color(a.color) })
      } else if (k === 'SetFloorIcon') {
        const items = this.iconMap.get(a.floor) ?? []
        items.push({ time: e.time, name: a.floorIcon ?? 'None' })
        this.iconMap.set(a.floor, items)
      } else if (k === 'AnimateTrack') this.animations.push(e)
    }
    this.animations.sort((a, b) => a.action.floor - b.action.floor || a.time - b.time)
  }
  beat(time: number) {
    const ts = this.tl.tempos,
      tempo =
        ts[
          Math.max(
            0,
            upper(ts, time, (x) => x.time),
          )
        ]
    return tempo.beat + ((time - tempo.time) * tempo.bpm) / 60
  }
  tile(index: number, time: number, beat: number) {
    const tile = this.tl.tiles[index],
      record = this.animations[upper(this.animations, tile.floor, (x) => x.action.floor)]
    const a = record?.action ?? this.tl.settings,
      delta = tile.beat - beat
    const kind = delta > 0 ? a.trackAnimation : a.trackDisappearAnimation
    const window = delta > 0 ? n(a.beatsAhead, 8) : n(a.beatsBehind, 1)
    const f =
      !kind || kind === 'None' || !animations.includes(kind)
        ? 1
        : lim(window - Math.abs(delta) + 1, 0, 1)
    const icons = this.iconMap.get(tile.floor)
    const icon = icons?.[upper(icons, time, (item) => item.time)]?.name
    return {
      opacity: f,
      scale: kind === 'Grow' || kind === 'Shrink' ? f : 1,
      x: (kind === 'SlideLeft' ? -1 : kind === 'SlideRight' ? 1 : 0) * (1 - f),
      y: (kind === 'MoveUp' ? -1 : kind === 'MoveDown' ? 1 : 0) * (1 - f),
      icon,
    }
  }
  sample(time: number, beat: number): PostFrame {
    const get = (key: string, base: number) => read(this.scene, key, beat, base, this.ease)
    const filters: string[] = []
    for (const f of this.filterNames) {
      const v = get(f, 0)
      if (v > 0)
        filters.push(
          f +
            '(' +
            (f === 'blur'
              ? lim(v * 4, 0, 12) + 'px'
              : f === 'brightness'
                ? 1 + v
                : f === 'hue-rotate'
                  ? v * 360 + 'deg'
                  : lim(v, 0, 1)) +
            ')',
        )
    }
    const scroll = this.scrolls[upper(this.scrolls, time, (x) => x.at)]
    const ornaments: Ornament[] = []
    for (const d of this.ornaments) {
      const readVal = (key: string) => read(d.lanes, key, beat, d.values[key], this.ease)
      const alpha = lim(readVal('opacity'), 0, 1)
      if (alpha < 0.002) continue
      const tile = this.tl.tiles[this.tl.floorIndex[d.floor]] ?? this.tl.tiles[0]
      ornaments.push({
        x: (d.relative === 'Tile' ? tile.x : 0) + readVal('x'),
        y: (d.relative === 'Tile' ? tile.y : 0) - readVal('y'),
        camera: d.relative === 'Camera' || d.relative === 'CameraAspect',
        sx: readVal('sx'),
        sy: readVal('sy'),
        rotation: readVal('rotation'),
        text: d.labels[upper(d.labels, beat, (x) => x.at)]?.text ?? d.text,
          image: d.frames[upper(d.frames, beat, (x) => x.at)]?.image ?? d.image,
        color: d.colors[upper(d.colors, beat, (x) => x.at)]?.value ?? d.initialColor,
        opacity: alpha,
        depth: d.depth,
        smooth: d.smooth,
      })
    }
    return {
      filter: filters.join(' ') || 'none',
      tileX: get('tileX', 1),
      tileY: get('tileY', 1),
      scrollX: scroll ? scroll.x + scroll.dx * (time - scroll.at) : 0,
      scrollY: scroll ? scroll.y + scroll.dy * (time - scroll.at) : 0,
      bloom: lim(get('bloom', 0), 0, 2),
      threshold: lim(get('threshold', 0.5), 0, 1),
      bloomColor: this.bloomColors[upper(this.bloomColors, beat, (x) => x.at)]?.value ?? '#ffffff',
      mirrors: this.mirrors[upper(this.mirrors, beat, (x) => x.at)]?.on ?? false,
      ornaments,
    }
  }
}
