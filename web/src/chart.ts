import { inspectVisual, visualSupport } from './visuals'
/** Geometry uses screen coordinates; chart angles increase counterclockwise. */
export interface ChartAction {
  floor: number
  eventType: string
  [key: string]: any
}
export interface Chart {
  angleData: number[]
  settings: Record<string, any>
  actions: ChartAction[]
  decorations: ChartAction[]
}
type Colour = 'fire' | 'ice' | 'extra'
export interface Planet {
  x: number
  y: number
  color: Colour
  fixed: boolean
}
export interface Tile {
  floor: number
  time: number
  beat: number
  x: number
  y: number
  bpm: number
  angle: number
  sweep: number
  direction: number
  radius: number
  margin: number
  checkpoint: boolean
  hold: number
  taps: number
  planets: number
  wait: number
  waitBeats: number
  color: string
  rotationEase: string
  markers: string[]
  pivotX: number
  pivotY: number
  fixedId: number
  movingId: number
  extraId: number
  free?: FreeArea
  layout?: { dx: number; dy: number; rotation: number; scale: number; opacity: number; sticky: boolean }
}
interface Tempo {
  beat: number
  time: number
  bpm: number
}
export interface VisualEvent {
  action: ChartAction
  time: number
  end: number
  beat: number
  endBeat: number
  from: number
  to: number
  gap: number
}
interface Keyframe {
  start: number
  end: number
  initial: number
  value: number
  ease: string
}
type Channels = Record<string, Keyframe[]>
export interface Timeline {
  tiles: Tile[]
  duration: number
  bpm: number
  offset: number
  pitch: number
  volume: number
  countdownTicks: number
  warnings: string[]
  blockers: string[]
  events: VisualEvent[]
  tempos: Tempo[]
  settings: Record<string, any>
  channels: Channels
  trackEvents: VisualEvent[]
  sceneEvents: VisualEvent[]
  floorIndex: number[]
}
const degree = Math.PI / 180
const wrap = (n: number) => ((n % 360) + 360) % 360
const bounded = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const num = (v: any, d: number) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d)
const on = (v: any) => v === true || v === 'Enabled' || v === 'True'
function color(v: any, defaultColor = '') {
  return typeof v === 'string' && /^(?:[\da-f]{6}|[\da-f]{8}|[\da-f]{3})$/i.test(v.replace(/^#/, ''))
    ? '#' + v.replace(/^#/, '')
    : defaultColor
}
const directions = 'RpJEToUqGQHWLxNZFVDYBCMA'
const relatives: Record<string, number> = {
  '5': 72,
  '6': -72,
  '7': 360 / 7,
  '8': -360 / 7,
  '9': -30,
  h: 60,
  j: -60,
  t: 120,
  y: -120,
}
export function decodePath(path: string): number[] {
  let previous = 0
  return Array.from(path, (ch, i) => {
    if (ch === '!') return 999
    const idx = directions.indexOf(ch)
    if (idx >= 0) previous = idx * 15
    else if (Object.hasOwn(relatives, ch)) previous = wrap(previous + relatives[ch])
    else throw Error('pathData ' + (i + 1) + '번째 방향 문자를 해석할 수 없습니다 (' + ch + ').')
    return previous
  })
}
// The original editor has emitted literal newlines in strings, trailing commas and
// comments. Tokenize quoted regions first so URLs and punctuation in titles survive.
function cleanJSON(text: string) {
  let out = '',
    pending = false,
    inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\' && i + 1 < text.length) {
        out += c + text[++i]
        continue
      }
      if (c === '"') inString = false
      out += c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : c
      continue
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      const stop = text.indexOf('*/', i + 2)
      if (stop < 0) throw Error('닫히지 않은 채보 주석입니다.')
      i = stop + 1
      continue
    }
    if (c === ',') {
      pending = true
      continue
    }
    if (/\s/.test(c)) {
      out += c
      continue
    }
    if (pending && c !== '}' && c !== ']') out += ','
    pending = false
    if (c === '"') inString = true
    out += c
  }
  return out
}
export function parseChart(text: string): Chart {
  let raw
  text = text.replace(/^\uFEFF/, '')
  try {
    raw = JSON.parse(text)
  } catch {
    try {
      raw = JSON.parse(cleanJSON(text))
    } catch {
      throw Error('채보 JSON을 읽을 수 없습니다. 괄호와 따옴표를 확인하세요.')
    }
  }
  if (!raw || typeof raw !== 'object') throw Error('채보 데이터가 필요합니다.')
  const angles = Array.isArray(raw.angleData)
    ? raw.angleData
    : typeof raw.pathData === 'string'
      ? decodePath(raw.pathData)
      : []
  if (!angles.length) throw Error('angleData 또는 pathData에 타일이 필요합니다.')
  if (angles.some((v: any) => v == null || v === '' || !Number.isFinite(Number(v))))
    throw Error('유효하지 않은 타일 각도가 있습니다.')
  const readActions = (xs: any) => {
    if (xs == null) return []
    if (!Array.isArray(xs) || xs.some((a) => !a || typeof a.eventType !== 'string'))
      throw Error('이벤트 형식이 올바르지 않습니다.')
    return xs.map((a) => ({ ...a, floor: num(a.floor, 0) }))
  }
  return {
    angleData: angles.map(Number),
    settings: raw.settings ?? {},
    actions: readActions(raw.actions),
    decorations: readActions(raw.decorations),
  }
}
const gameplay = new Set(
  'SetSpeed Twirl Pause Hold MultiPlanet Multitap ScaleRadius ScaleMargin SetPlanetRotation Checkpoint FreeRoam FreeRoamTwirl FreeRoamRemove'.split(
    ' ',
  ),
)
const sounds = new Set(['SetHitsound', 'PlaySound', 'SetHoldSound'])
const supportedVisual = new Set([
  ...Object.keys(visualSupport),
  ...sounds,
  ...'MoveCamera PositionTrack MoveTrack ColorTrack RecolorTrack ChangeTrack ScalePlanets CustomBackground Flash ShakeScreen RepeatEvents'.split(
    ' ',
  ),
])
const visualOnly = new Set(
  'SetFrameRate AddObject SetObject SetDefaultText AddParticle SetParticle EmitParticle Hide FreeRoamWarning'.split(
    ' ',
  ),
)
const ignore = new Set(['EditorComment', 'Bookmark'])
export const compatibilityTable = [
  ['SetSpeed · Twirl · Pause', '지원', 'BPM·배수, 박자 위치에서의 변속, 방향 전환, 정지 박수'],
  ['Hold · Multitap · MultiPlanet', '지원', '시작·해제 입력, 두 키 동시 판정, 2·3행성 타이밍과 궤도'],
  ['ScaleRadius · ScaleMargin · Checkpoint', '지원', '반지름·판정 폭의 배율, 재시작 지점'],
  ['SetPlanetRotation', '부분 지원', '단일 easing 구간. 분할 회전은 가져오기 차단'],
  [
    'FreeRoam · FreeRoamTwirl · FreeRoamRemove',
    '부분 지원',
    '사각 격자 자유 이동·방향 전환·영역 제거. 복합 충돌 구간 차단',
  ],
  ['MoveCamera · ScalePlanets', '부분 지원', '타일·플레이어·월드 기준 위치·회전·줌, 전체 행성 배율'],
  ['CustomBackground', '지원', '로컬 배경 이미지·색조·화면 맞춤·원본 크기·타일링·시차'],
  [
    'ColorTrack · ChangeTrack · RecolorTrack',
    '부분 지원',
    '단색과 타일 범위. 텍스처·맥동·그라데이션 경고',
  ],
  ['PositionTrack · MoveTrack', '부분 지원', '시각 위치·크기·회전·불투명도, 범위와 간격'],
  ['RepeatEvents', '부분 지원', '같은 층의 태그 시각 이벤트를 지정 박자·층 간격으로 반복'],
  ['Flash · ShakeScreen', '부분 지원', '색·불투명도 보간, 흔들림 강도. 단일 화면 레이어'],
  ...Object.entries(visualSupport).map(([name, scope]) => [name, '부분 지원', scope]),
  [
    'SetHitsound · PlaySound · SetHoldSound',
    '부분 지원',
    '로컬 효과음 파일·팬·루프와 홀드 시작·중간·끝음. 기본 음색은 자체 합성',
  ],
]
const easingNames = new Set([
  'Linear',
  'InSine',
  'OutSine',
  'InOutSine',
  'InQuad',
  'OutQuad',
  'InOutQuad',
  'InCubic',
  'OutCubic',
  'InOutCubic',
  'InQuart',
  'OutQuart',
  'InOutQuart',
  'InQuint',
  'OutQuint',
  'InOutQuint',
  'InExpo',
  'OutExpo',
  'InOutExpo',
  'InCirc',
  'OutCirc',
  'InOutCirc',
  'InBack',
  'OutBack',
  'InOutBack',
  'InBounce',
  'OutBounce',
  'InOutBounce',
  'InElastic',
  'OutElastic',
  'InOutElastic',
])
function bounceOut(t: number) {
  const n = 7.5625,
    d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}
export function ease(t: number, kind = 'Linear'): number {
  t = bounded(t, 0, 1)
  if (t === 0 || t === 1 || kind === 'Linear') return t
  const curve = kind.replace(/^(?:InOut|Out|In)/, '')
  const input = (x: number) => {
    switch (curve) {
      case 'Sine':
        return 1 - Math.cos((x * Math.PI) / 2)
      case 'Quad':
        return x * x
      case 'Cubic':
        return x ** 3
      case 'Quart':
        return x ** 4
      case 'Quint':
        return x ** 5
      case 'Expo':
        return x === 0 ? 0 : 2 ** (10 * x - 10)
      case 'Circ':
        return 1 - Math.sqrt(1 - x * x)
      case 'Back':
        return 2.70158 * x ** 3 - 1.70158 * x * x
      case 'Bounce':
        return 1 - bounceOut(1 - x)
      case 'Elastic':
        return -(2 ** (10 * x - 10)) * Math.sin(((10 * x - 10.75) * 2 * Math.PI) / 3)
      default:
        return x
    }
  }
  if (kind.startsWith('InOut')) return t < 0.5 ? input(2 * t) / 2 : 1 - input(2 - 2 * t) / 2
  return kind.startsWith('Out') ? 1 - input(1 - t) : input(t)
}
function lastAt<T>(list: T[], v: number, key: (item: T) => number) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (key(list[m]) <= v) lo = m + 1
    else hi = m
  }
  return lo - 1
}
function timeAt(tempos: Tempo[], beat: number) {
  const tempo =
    tempos[
      Math.max(
        0,
        lastAt(tempos, beat, (t) => t.beat),
      )
    ]
  return tempo.time + ((beat - tempo.beat) * 60) / tempo.bpm
}
export function beatAt(tempos: Tempo[], time: number) {
  const tempo =
    tempos[
      Math.max(
        0,
        lastAt(tempos, time, (t) => t.time),
      )
    ]
  return tempo.beat + ((time - tempo.time) * tempo.bpm) / 60
}
function tileReference(ref: any, floor: number, lastFloor: number) {
  if (!Array.isArray(ref)) return floor
  const anchor = ref[1] === 'Start' ? 0 : ref[1] === 'End' ? lastFloor : floor
  return bounded(anchor + Math.trunc(num(ref[0], 0)), 0, lastFloor)
}
function eventGroups(chart: Chart, warn: Set<string>, blocked: Set<string>) {
  const groups = new Map<number, ChartAction[]>(),
    all = [...chart.actions, ...chart.decorations]
  const conditional = new Set<string>()
  for (const a of all) {
    if (a.eventType !== 'SetConditionalEvents' || on(a.editorOnly) || a.active === false) continue
    for (const [key, value] of Object.entries(a)) {
      if (key.endsWith('Tag') && key !== 'eventTag' && typeof value === 'string')
        for (const tag of value.trim().split(/\s+/)) {
          if (tag && tag !== 'NONE') conditional.add(tag)
        }
    }
  }
  for (const a of all) {
    if (on(a.editorOnly) || a.active === false || a.active === 'Disabled') continue
    if (!Number.isInteger(a.floor) || a.floor < 0 || a.floor > chart.angleData.length) {
      blocked.add('이벤트 타일 번호를 확인하세요 (' + a.eventType + ').')
      continue
    }
    if (ignore.has(a.eventType)) continue
    if (a.eventType === 'SetConditionalEvents') {
      warn.add('SetConditionalEvents · 판정별 조건 연출을 생략합니다.')
      continue
    }
    const conditionalTarget = [a.eventTag, a.eventType === 'RepeatEvents' ? a.tag : ''].some(
      (tags) => typeof tags === 'string' && tags.split(/\s+/).some((tag) => conditional.has(tag)),
    )
    if (conditionalTarget) {
      if (
        gameplay.has(a.eventType) ||
        (a.hitboxType && a.hitboxType !== 'None') ||
        (!supportedVisual.has(a.eventType) && !visualOnly.has(a.eventType))
      )
        blocked.add('SetConditionalEvents · 조건부 플레이 이벤트 ' + a.eventType + ' 미지원')
      continue
    }
    if (
      (a.hitboxType && a.hitboxType !== 'None') ||
      on(a.hitbox) ||
      (typeof a.hitbox === 'string' && !['None', 'Disabled', 'False'].includes(a.hitbox))
    ) {
      blocked.add(a.eventType + ' · 충돌 장식 미지원')
      continue
    }
    if (visualOnly.has(a.eventType)) {
      warn.add(a.eventType + ' · 시각/음향 효과 생략')
      continue
    }
    if (!gameplay.has(a.eventType) && !supportedVisual.has(a.eventType)) {
      blocked.add(a.eventType + ' · 플레이 동작을 검증할 수 없습니다.')
      continue
    }
    if (sounds.has(a.eventType))
      warn.add(a.eventType + ' · 기본 효과음 이름은 자체 합성음으로 재생합니다.')
    if (
      a.eventType === 'SetHitsound' &&
      ((a.gameSound && a.gameSound !== 'Hitsound') || num(a.duration, 0) !== 0)
    )
      warn.add('SetHitsound · 특수 게임 소리·전환 효과 미지원')
    if (Object.hasOwn(visualSupport, a.eventType)) {
      const reason = inspectVisual(a)
      if (reason) warn.add(reason)
    }
    const bucket = groups.get(a.floor) ?? []
    bucket.push(a)
    groups.set(a.floor, bucket)
    if (gameplay.has(a.eventType) && a.eventType !== 'SetSpeed' && num(a.angleOffset, 0) !== 0)
      blocked.add(a.eventType + ' · 타일 사이에서 발생하는 이벤트 미지원')
    if (a.ease && !easingNames.has(a.ease))
      (a.eventType === 'SetPlanetRotation' ? blocked : warn).add(
        a.eventType + ' · ' + a.ease + ' easing 미지원',
      )
  }
  return groups
}
export function compileChart(chart: Chart): Timeline {
  const settings = chart.settings,
    n = chart.angleData.length
  const bpm = num(settings.bpm, 100),
    offset = num(settings.offset, 0) / 1000
  if (!(bpm > 0) || !Number.isFinite(bpm)) throw Error('BPM은 양수여야 합니다.')
  const warn = new Set<string>(),
    blocked = new Set<string>()
  const groups = eventGroups(chart, warn, blocked)
  if (settings.requiredMods?.length) blocked.add('필수 모드가 지정된 채보입니다.')
  if (
    settings.bgDisplayMode &&
    !['FitToScreen', 'Unscaled', 'Tiled', 'TiledToScreen'].includes(settings.bgDisplayMode)
  )
    warn.add('배경 표시 방식 ' + settings.bgDisplayMode + '을 화면 맞춤으로 표시합니다.')
  if (settings.trackTexture || (settings.trackColorType && settings.trackColorType !== 'Single'))
    warn.add('트랙 텍스처·다색 효과는 기본 색으로 표시합니다.')
  let direction = 1,
    radius = 1,
    margin = 1,
    planets = 2,
    rotationEase = String(settings.planetEase ?? 'Linear')
  let x = 0,
    y = 0,
    prevX = -1,
    prevY = 0,
    angle = 0,
    beat = 0,
    trackColor = color(settings.trackColor)
  let fixedId = 0,
    movingId = 1,
    extraId = 2
  const origin: Tile = {
    floor: 0,
    time: 0,
    beat: 0,
    x,
    y,
    bpm,
    angle,
    sweep: 180,
    direction,
    radius,
    margin,
    checkpoint: false,
    hold: 0,
    taps: 1,
    planets,
    wait: 0,
    waitBeats: 0,
    color: trackColor,
    rotationEase,
    markers: [],
    pivotX: 0,
    pivotY: 0,
    fixedId,
    movingId,
    extraId,
  }
  const tiles = [origin],
    floorBeats: number[] = [],
    floorIndex: number[] = []
  const speedEvents: { beat: number; action: ChartAction }[] = []
  const visual: { beat: number; action: ChartAction }[] = []
  const holdIndices = new Set<number>()
  if (!easingNames.has(rotationEase) || num(settings.planetEaseParts, 1) !== 1)
    blocked.add('초기 행성 회전 easing 분할 또는 유형 미지원')
  for (let floor = 0; floor <= n; floor++) {
    floorBeats[floor] = beat
    floorIndex[floor] = tiles.length - 1
    const here = tiles[tiles.length - 1]
    let pauseBeats = 0,
      holdBeats = 0,
      nextColor = trackColor
    const localActions = groups.get(floor) ?? []
    const free = localActions.find((a) => a.eventType === 'FreeRoam')
    if (free) {
      const area = compileFreeArea(free, localActions, blocked)
      here.free = area
      if (
        planets === 3 ||
        localActions.some((a) => ['MultiPlanet', 'Hold', 'Pause'].includes(a.eventType)) ||
        chart.angleData[floor] === 999 ||
        floor === n
      )
        blocked.add('FreeRoam · 다중 행성·홀드·중간 회전·종료 타일 조합 미지원')
      warn.add('FreeRoam · 격자 이동과 출구 복귀를 지원합니다. 전환 연출과 효과음은 간소화합니다.')
    } else if (localActions.some((a) => ['FreeRoamTwirl', 'FreeRoamRemove'].includes(a.eventType)))
      blocked.add('FreeRoam · 격자 없는 자유 이동 특수 타일')
    for (const a of groups.get(floor) ?? []) {
      if (gameplay.has(a.eventType)) here.markers.push(a.eventType)
      switch (a.eventType) {
        case 'SetSpeed':
          speedEvents.push({ beat: beat + num(a.angleOffset, 0) / 180, action: a })
          break
        case 'Twirl':
          direction *= -1
          break
        case 'Checkpoint':
          here.checkpoint = true
          break
        case 'ScaleRadius':
          radius = num(a.scale, 100) / 100
          if (radius <= 0) blocked.add('ScaleRadius · 양의 반지름이 필요합니다.')
          break
        case 'ScaleMargin':
          margin = num(a.scale, 100) / 100
          if (margin <= 0) blocked.add('ScaleMargin · 양의 판정 폭이 필요합니다.')
          break
        case 'Pause':
          pauseBeats += num(a.duration, 1)
          break
        case 'Hold':
          holdBeats += 2 * num(a.duration, 1)
          holdIndices.add(tiles.length - 1)
          break
        case 'Multitap':
          here.taps = 2
          break
        case 'FreeRoam':
        case 'FreeRoamTwirl':
        case 'FreeRoamRemove':
          break
        case 'MultiPlanet':
          if ([3, '3', 'ThreePlanets'].includes(a.planets)) planets = 3
          else if ([2, '2', 'TwoPlanets'].includes(a.planets)) planets = 2
          else blocked.add('MultiPlanet · 알 수 없는 행성 수')
          if (planets === 2 && (fixedId === 2 || movingId === 2)) {
            if (fixedId === 2) fixedId = 1 - (movingId === 1 ? 1 : 0)
            movingId = 1 - fixedId
            extraId = 2
          }
          break
        case 'SetPlanetRotation':
          rotationEase = a.ease ?? 'Linear'
          if (num(a.easeParts, 1) !== 1) blocked.add('SetPlanetRotation · 분할 easing 미지원')
          break
        case 'ColorTrack':
        case 'ChangeTrack':
          here.color = color(a.trackColor, trackColor)
          if (!on(a.justThisTile)) nextColor = here.color
          if (
            a.trackTexture ||
            (a.trackColorType && a.trackColorType !== 'Single') ||
            (a.trackColorPulse && a.trackColorPulse !== 'None')
          )
            warn.add(a.eventType + ' · 단색만 적용')
          if (a.eventType === 'ChangeTrack' && a.trackAnimation && a.trackAnimation !== 'None')
            warn.add('ChangeTrack · 등장 애니메이션 생략')
          break
        default:
          visual.push({ beat: beat + num(a.angleOffset, 0) / 180, action: a })
      }
    }
    trackColor = nextColor
    if (floor === n) break
    const target = chart.angleData[floor]
    if (target === 999) {
      if (floor === 0 || floor === n - 1)
        warn.add('시작·끝의 중간 회전 타일은 입력 대상에서 제외됩니다.')
      here.markers.push('Midspin')
      if (pauseBeats || holdBeats) blocked.add('중간 회전과 홀드·정지의 동시 배치 미지원')
      ;[x, prevX] = [prevX, x]
      ;[y, prevY] = [prevY, y]
      ;[fixedId, movingId] = [movingId, fixedId]
      angle = wrap(angle + 180)
      continue
    }
    const exit = wrap(target)
    const afterMidspin = floor > 0 && chart.angleData[floor - 1] === 999
    // The opening and the first physical arc after a midspin use the base
    // entry ray even when a third planet is active.
    const triangleOffset = planets === 3 && floor > 0 && !afterMidspin ? 60 : 0
    let sweep = wrap(direction * (angle + 180 - exit) - triangleOffset)
    if (sweep < 0.0000573 || 360 - sweep < 0.0000573) sweep = floor === 0 ? 0 : 360
    if (here.free && free) {
      const baseArc = wrap(angle + 180 - exit) || 360
      const baseBeats = baseArc / 180
      pauseBeats += Math.max(baseBeats, here.free.duration - baseBeats)
    }
    if (pauseBeats < 0 || holdBeats < 0) blocked.add('음수 정지·홀드 길이 미지원')
    const waitBeats = Math.max(0, pauseBeats)
    // A hold contributes full revolutions. The ending tile is reached on release.
    sweep += Math.max(0, holdBeats) * 180
    beat += sweep / 180 + waitBeats
    prevX = x
    prevY = y
    x += radius * Math.cos(exit * degree)
    y -= radius * Math.sin(exit * degree)
    tiles.push({
      floor: floor + 1,
      time: 0,
      beat,
      x,
      y,
      bpm,
      angle: exit,
      sweep,
      direction,
      radius,
      margin,
      checkpoint: false,
      hold: 0,
      taps: 1,
      planets,
      wait: 0,
      waitBeats,
      color: trackColor,
      rotationEase,
      markers: [],
      pivotX: prevX,
      pivotY: prevY,
      fixedId,
      movingId,
      extraId,
    })
    if (planets === 2) [fixedId, movingId] = [movingId, fixedId]
    else [fixedId, movingId, extraId] = [movingId, extraId, fixedId]
    angle = exit
  }
  if (tiles.length < 2) throw Error('플레이할 타일이 없습니다.')
  const tempos: Tempo[] = [
    { beat: speedEvents.reduce((min, e) => Math.min(min, e.beat), 0), time: 0, bpm },
  ]
  for (const e of speedEvents.sort((a, b) => a.beat - b.beat)) {
    const prev = tempos[tempos.length - 1],
      a = e.action
    const nextBpm =
      a.speedType === 'Multiplier' ? prev.bpm * num(a.bpmMultiplier, 1) : num(a.beatsPerMinute, bpm)
    if (nextBpm <= 0 || !Number.isFinite(nextBpm)) {
      blocked.add('SetSpeed · BPM이 양수여야 합니다.')
      continue
    }
    tempos.push({ beat: e.beat, time: timeAt(tempos, e.beat), bpm: nextBpm })
  }
  const base = offset - 60 / bpm - timeAt(tempos, 0)
  tempos.forEach((t) => (t.time += base))
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i],
      startBeat = i > 0 ? tiles[i - 1].beat : 0
    tile.time = timeAt(tempos, tile.beat)
    tile.bpm =
      tempos[
        Math.max(
          0,
          lastAt(tempos, tile.beat - 1e-9, (t) => t.beat),
        )
      ].bpm
    tile.wait = timeAt(tempos, startBeat + tile.waitBeats) - timeAt(tempos, startBeat)
  }
  for (const i of holdIndices) {
    if (i === 0 || i + 1 === tiles.length) blocked.add('Hold · 시작과 끝에 입력 타일이 필요합니다.')
    else tiles[i].hold = tiles[i + 1].time - tiles[i].time
  }
  const originals = visual.slice()
  const byFloor = new Map<number, typeof originals>()
  for (const e of originals) {
    const list = byFloor.get(e.action.floor) ?? []
    list.push(e)
    byFloor.set(e.action.floor, list)
  }
  const events: VisualEvent[] = []
  for (const { beat: initial, action: a } of originals) {
    if (a.eventType !== 'RepeatEvents') continue
    const tag = String(a.tag ?? a.eventTag ?? '').trim()
    const tagMatch = (ev: ChartAction) =>
      ev.eventType !== 'RepeatEvents' &&
      Boolean(tag) &&
      String(ev.eventTag ?? '')
        .split(/\s+/)
        .includes(tag)
    if ((groups.get(a.floor) ?? []).some((ev) => tagMatch(ev) && gameplay.has(ev.eventType))) {
      blocked.add('RepeatEvents · 플레이 이벤트 반복 미지원')
      continue
    }
    if (num(a.intervalRandom, 0) !== 0) warn.add('RepeatEvents · 무작위 간격 생략')
    const count = Math.max(0, Math.floor(num(a.repetitions, 1)))
    if (count > 5000) {
      warn.add('RepeatEvents · 대형 시각 반복 생략')
      continue
    }
    for (const template of byFloor.get(a.floor) ?? []) {
      if (!tagMatch(template.action)) continue
      for (let j = 1; j <= count; j++) {
        const repeatFloor = a.floor + j * Math.trunc(num(a.floorCount, 1))
        const byTile = a.repeatType === 'Floor'
        if (byTile && repeatFloor > n) break
        const copyFloor = byTile && on(a.executeOnCurrentFloor) ? repeatFloor : template.action.floor
        const repeatBeat = byTile
          ? floorBeats[repeatFloor] - floorBeats[a.floor]
          : num(a.interval, 1) * j
        if (visual.length > 100000) {
          warn.add('RepeatEvents · 대형 시각 반복 일부 생략')
          break
        }
        visual.push({
          action: { ...template.action, floor: copyFloor },
          beat: template.beat + repeatBeat + initial - floorBeats[a.floor],
        })
      }
    }
  }
  for (const e of visual.sort((a, b) => a.beat - b.beat)) {
    const a = e.action
    if (a.eventType === 'RepeatEvents') continue
    const endBeat = e.beat + Math.max(0, num(a.duration, 0))
    const position = a.eventType === 'PositionTrack'
    const from = tileReference(a.startTile, a.floor, n),
      to = position && !on(a.justThisTile) ? n : tileReference(a.endTile, a.floor, n)
    if (position && (num(a.rotation, 0) !== 0 || num(a.scale, 100) !== 100))
      warn.add('PositionTrack · 회전·크기는 타일 메시 기준으로 적용합니다.')
    if (a.eventType === 'MoveCamera' && !['Tile', 'Player', 'Global', undefined].includes(a.relativeTo))
      warn.add('MoveCamera · ' + a.relativeTo + ' 기준을 타일 기준으로 대체')
    if (a.eventType === 'ScalePlanets' && a.targetPlanet && a.targetPlanet !== 'All')
      warn.add('ScalePlanets · 개별 행성 대신 전체 크기 적용')
    if (
      a.eventType === 'CustomBackground' &&
      a.bgDisplayMode &&
      !['FitToScreen', 'Unscaled', 'Tiled', 'TiledToScreen'].includes(a.bgDisplayMode)
    )
      warn.add('CustomBackground · ' + a.bgDisplayMode + '을 화면 맞춤으로 표시합니다.')
    if (a.eventType === 'RecolorTrack' && a.trackColorType && a.trackColorType !== 'Single')
      warn.add('RecolorTrack · 단색만 적용')
    events.push({
      action: a,
      time: timeAt(tempos, e.beat),
      end: timeAt(tempos, endBeat),
      beat: e.beat,
      endBeat,
      from,
      to,
      gap: 1 + Math.max(0, Math.trunc(num(a.gapLength, 0))),
    })
  }
  const timeline: Timeline = {
    tiles,
    duration: tiles[tiles.length - 1].time,
    bpm,
    offset,
    pitch: num(settings.pitch, 100) / 100,
    volume: num(settings.volume, 100) / 100,
    countdownTicks: bounded(Math.trunc(num(settings.countdownTicks, 4)), 0, 32),
    warnings: [...warn],
    blockers: [...blocked],
    events,
    tempos,
    settings,
    channels: {},
    trackEvents: [],
    sceneEvents: [],
    floorIndex,
  }
  if (timeline.pitch <= 0) timeline.blockers.push('재생 피치는 양수여야 합니다.')
  compileLayout(timeline, groups)
  compileVisuals(timeline)
  return timeline
}
function compileLayout(tl: Timeline, groups: Map<number, ChartAction[]>) {
  let dx = 0,
    dy = 0,
    rotation = 0,
    scale = 1,
    opacity = 1,
    sticky = on(tl.settings.stickToFloors)
  for (const tile of tl.tiles) {
    let state = { dx, dy, rotation, scale, opacity, sticky }
    for (const a of groups.get(tile.floor) ?? []) {
      if (a.eventType !== 'PositionTrack') continue
      const ref = tileReference(a.relativeTo, tile.floor, tl.floorIndex.length - 1)
      const anchor = tl.tiles[tl.floorIndex[ref]] ?? tile
      const base = ref === tile.floor ? state : (anchor.layout ?? { dx, dy })
      state = {
        dx: anchor.x + base.dx + num(a.positionOffset?.[0], 0) - tile.x,
        dy: anchor.y + base.dy - num(a.positionOffset?.[1], 0) - tile.y,
        rotation: num(a.rotation, state.rotation),
        scale: num(a.scale, state.scale * 100) / 100,
        opacity: num(a.opacity, state.opacity * 100) / 100,
        sticky: a.stickToFloors === undefined ? state.sticky : on(a.stickToFloors),
      }
      if (!on(a.justThisTile)) ({ dx, dy, rotation, scale, opacity, sticky } = state)
    }
    tile.layout = state
  }
}
function channelValue(channels: Channels, key: string, beat: number, initial: number) {
  const list = channels[key]
  if (!list) return initial
  const i = lastAt(list, beat, (k) => k.start)
  if (i < 0) return initial
  const k = list[i]
  if (k.end <= k.start || beat >= k.end) return k.value
  return k.initial + (k.value - k.initial) * ease((beat - k.start) / (k.end - k.start), k.ease)
}
function setChannel(
  channels: Channels,
  key: string,
  ev: VisualEvent,
  value: any,
  initial: number,
  factor = 1,
) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return
  const previous = channelValue(channels, key, ev.beat, initial)
  ;(channels[key] ??= []).push({
    start: ev.beat,
    end: ev.endBeat,
    initial: previous,
    value: Number(value) * factor,
    ease: ev.action.ease ?? 'Linear',
  })
}
function compileVisuals(tl: Timeline) {
  const c = tl.channels,
    s = tl.settings
  for (const e of tl.events) {
    const a = e.action
    switch (a.eventType) {
      case 'MoveCamera':
        setChannel(c, 'zoom', e, a.zoom, num(s.zoom, 100) / 100, 0.01)
        setChannel(c, 'rotation', e, a.rotation, num(s.rotation, 0))
        setChannel(c, 'x', e, a.position?.[0], num(s.position?.[0], 0))
        setChannel(c, 'y', e, a.position?.[1], -num(s.position?.[1], 0), -1)
        tl.sceneEvents.push(e)
        break
      case 'ScalePlanets':
        setChannel(c, 'planetScale', e, a.scale, 1, 0.01)
        break
      case 'PositionTrack':
        break
      case 'MoveTrack':
      case 'RecolorTrack':
        tl.trackEvents.push(e)
        break
      default:
        tl.sceneEvents.push(e)
    }
  }
}
function interpolateColor(a: string, b: string, t: number) {
  if (a === b || t <= 0) return a
  if (t >= 1) return b
  if (!/^#[a-f0-9]{6}/i.test(a) || !/^#[a-f0-9]{6}/i.test(b)) return b
  let result = '#'
  for (const index of [1, 3, 5]) {
    const aByte = parseInt(a.slice(index, index + 2), 16),
      bByte = parseInt(b.slice(index, index + 2), 16)
    result += bounded(Math.round(aByte + (bByte - aByte) * t), 0, 255)
      .toString(16)
      .padStart(2, '0')
  }
  return result
}
const sceneCache = new WeakMap<Timeline, Map<string, VisualEvent[]>>()
function bySceneKind(tl: Timeline) {
  let map = sceneCache.get(tl)
  if (!map) {
    map = new Map()
    for (const e of tl.sceneEvents) {
      const list = map.get(e.action.eventType) ?? []
      list.push(e)
      map.set(e.action.eventType, list)
    }
    sceneCache.set(tl, map)
  }
  return map
}
export interface BackgroundStyle {
  image: string
  tint: string
  mode: string
  scale: number
  parallaxX: number
  parallaxY: number
  smooth: boolean
  lockRotation: boolean
  loop: boolean
}
function readBackground(a: Record<string, any>, prior?: BackgroundStyle): BackgroundStyle {
  const flag = (key: string, base: boolean) => (a[key] == null ? base : on(a[key]))
  return {
    image: String(a.bgImage ?? prior?.image ?? ''),
    tint: color(a.imageColor ?? a.bgImageColor, prior?.tint ?? '#ffffff'),
    mode: a.bgDisplayMode ?? prior?.mode ?? 'FitToScreen',
    scale: bounded(num(a.scalingRatio ?? a.unscaledSize, (prior?.scale ?? 1) * 100) / 100, 0.001, 100),
    parallaxX: num(a.parallax?.[0], (prior?.parallaxX ?? 1) * 100) / 100,
    parallaxY: num(a.parallax?.[1], (prior?.parallaxY ?? 1) * 100) / 100,
    smooth: flag('imageSmoothing', prior?.smooth ?? true),
    lockRotation: flag('lockRot', prior?.lockRotation ?? false),
    loop: flag('loopBG', prior?.loop ?? false),
  }
}
const backgroundCache = new WeakMap<
  Timeline,
  { beat: number; image: BackgroundStyle; color: string }[]
>()
function backgroundAt(tl: Timeline, events: VisualEvent[], beat: number) {
  let values = backgroundCache.get(tl)
  if (!values) {
    values = [
      { beat: -Infinity, image: readBackground(tl.settings), color: color(tl.settings.backgroundColor) },
    ]
    for (const event of events) {
      const prev = values[values.length - 1]
      values.push({
        beat: event.beat,
        image: readBackground(event.action, prev.image),
        color: color(event.action.color, prev.color),
      })
    }
    backgroundCache.set(tl, values)
  }
  return values[lastAt(values, beat, (s) => s.beat)]
}
export function sampleScene(tl: Timeline, time: number) {
  const c = tl.channels,
    s = tl.settings,
    b = beatAt(tl.tempos, time),
    map = bySceneKind(tl)
  const latest = (key: string) => {
    const es = map.get(key)
    return es?.[lastAt(es, b, (e) => e.beat)]
  }
  const bg = backgroundAt(tl, map.get('CustomBackground') ?? [], b),
    flash = latest('Flash'),
    shake = latest('ShakeScreen'),
    camera = latest('MoveCamera')
  const mode = camera?.action.relativeTo ?? s.relativeTo ?? 'Player'
  const still = (e: VisualEvent) =>
    e.endBeat > e.beat ? ease((b - e.beat) / (e.endBeat - e.beat), e.action.ease) : 1
  const fp = flash ? still(flash) : 1
  let opacity = 0,
    flashColor = '#ffffff'
  if (flash) {
    opacity =
      (num(flash.action.startOpacity, 100) * (1 - fp) + num(flash.action.endOpacity, 0) * fp) / 100
    flashColor = interpolateColor(
      color(flash.action.startColor, '#ffffff'),
      color(flash.action.endColor, '#ffffff'),
      fp,
    )
  }
  return {
    x: channelValue(c, 'x', b, num(s.position?.[0], 0)),
    y: channelValue(c, 'y', b, -num(s.position?.[1], 0)),
    zoom: Math.max(0.01, channelValue(c, 'zoom', b, num(s.zoom, 100) / 100)),
    rotation: channelValue(c, 'rotation', b, num(s.rotation, 0)),
    cameraMode: (mode === 'Global' ? 'Global' : mode === 'Player' ? 'Player' : 'Tile') as
      | 'Global'
      | 'Player'
      | 'Tile',
    cameraFloor: camera?.action.floor ?? 0,
    background: bg.color,
    backgroundStyle: bg.image,
    flashColor,
    flashOpacity: bounded(opacity, 0, 1),
    flashBehind: flash?.action.plane === 'Background',
    shake:
      shake && b < shake.endBeat
        ? (num(shake.action.strength ?? shake.action.intensity, 50) / 100) * (1 - still(shake))
        : 0,
    planetScale: channelValue(c, 'planetScale', b, 1),
  }
}
interface FloorVisuals {
  channels: Channels
  colors: { beat: number; end: number; initial: string; value: string; ease: string }[]
}
const trackCache = new WeakMap<Timeline, Map<number, FloorVisuals>>()
function floorVisuals(tl: Timeline, tile: Tile) {
  let cache = trackCache.get(tl)
  if (!cache) {
    cache = new Map()
    trackCache.set(tl, cache)
  }
  const stored = cache.get(tile.floor)
  if (stored) return stored
  const c: Channels = {},
    colors: FloorVisuals['colors'] = []
  let currentColor = tile.color
  const selected = tl.trackEvents.filter(
    (e) => tile.floor >= e.from && tile.floor <= e.to && (tile.floor - e.from) % e.gap === 0,
  )
  // PositionTrack sets the static editor layout before countdown.
  selected.sort(
    (a, b) =>
      Number(b.action.eventType === 'PositionTrack') - Number(a.action.eventType === 'PositionTrack'),
  )
  for (let e of selected) {
    const a = e.action
    if (a.eventType === 'RecolorTrack') {
      const previous = colors.at(-1)
      if (previous) {
        const p =
          previous.end === previous.beat
            ? 1
            : ease((e.beat - previous.beat) / (previous.end - previous.beat), previous.ease)
        currentColor = interpolateColor(previous.initial, previous.value, p)
      }
      colors.push({
        beat: e.beat,
        end: e.endBeat,
        initial: currentColor,
        value: color(a.trackColor, currentColor),
        ease: a.ease ?? 'Linear',
      })
      continue
    }
    if (a.eventType === 'PositionTrack')
      e = { ...e, beat: -Number.MAX_VALUE, endBeat: -Number.MAX_VALUE }
    setChannel(c, 'x', e, a.positionOffset?.[0], 0)
    setChannel(c, 'y', e, a.positionOffset?.[1], 0, -1)
    setChannel(c, 'scale', e, Array.isArray(a.scale) ? a.scale[0] : a.scale, 1, 0.01)
    setChannel(c, 'opacity', e, a.opacity, 1, 0.01)
    setChannel(c, 'rotation', e, a.rotationOffset ?? a.rotation, 0)
  }
  const result = { channels: c, colors }
  // Only visible tiles need compiled animation channels during long levels.
  if (cache.size > 512) cache.delete(cache.keys().next().value!)
  cache.set(tile.floor, result)
  return result
}
export function sampleTrack(tl: Timeline, index: number, time: number) {
  const tile = tl.tiles[index]
  const layout = tile.layout
  const result = {
    x: tile.x + (layout?.dx ?? 0),
    y: tile.y + (layout?.dy ?? 0),
    scale: layout?.scale ?? 1,
    opacity: layout?.opacity ?? 1,
    rotation: layout?.rotation ?? 0,
    color: tile.color,
  }
  if (!tl.trackEvents.length) return result
  const { channels: c, colors } = floorVisuals(tl, tile),
    beat = beatAt(tl.tempos, time)
  result.x += channelValue(c, 'x', beat, 0)
  result.y += channelValue(c, 'y', beat, 0)
  result.scale *= channelValue(c, 'scale', beat, 1)
  result.opacity *= bounded(channelValue(c, 'opacity', beat, 1), 0, 1)
  result.rotation += channelValue(c, 'rotation', beat, 0)
  const k = colors[lastAt(colors, beat, (i) => i.beat)]
  if (k)
    result.color = interpolateColor(
      k.initial,
      k.value,
      k.end === k.beat ? 1 : ease((beat - k.beat) / (k.end - k.beat), k.ease),
    )
  return result
}
const planetColors: Colour[] = ['fire', 'ice', 'extra']
export function samplePlanets(tl: Timeline, landedIndex: number, time: number): Planet[] {
  const roam = freeState(tl, landedIndex, time)
  if (roam) return roamPlanets(tl, landedIndex, time, roam)
  const ending = landedIndex >= tl.tiles.length - 1
  const index = bounded(landedIndex + 1, 1, tl.tiles.length - 1),
    tile = tl.tiles[index],
    prev = tl.tiles[index - 1]
  // Absolute time -> musical beat -> swept angle. Input never changes this relation.
  const beat = beatAt(tl.tempos, time)
  const progressed = (beat - prev.beat - tile.waitBeats) * 180
  const clamped = bounded(progressed, 0, tile.sweep)
  const sweep =
    tile.rotationEase === 'Linear' || tile.sweep === 0
      ? clamped
      : ease(clamped / tile.sweep, tile.rotationEase) * tile.sweep
  const overshoot = ending ? 0 : Math.max(0, progressed - tile.sweep)
  const endAngle = -tile.angle * degree
  const theta = endAngle + (sweep + overshoot - tile.sweep) * degree * tile.direction
  const orbit = (id: number, a: number): Planet => ({
    x: tile.pivotX + tile.radius * Math.cos(a),
    y: tile.pivotY + tile.radius * Math.sin(a),
    color: planetColors[id],
    fixed: false,
  })
  const result: Planet[] = [
    { x: tile.pivotX, y: tile.pivotY, color: planetColors[tile.fixedId], fixed: true },
    orbit(tile.movingId, theta),
  ]
  if (tile.planets === 3) result.push(orbit(tile.extraId, theta - (tile.direction * Math.PI) / 3))
  const stickyPivot = prev.layout?.sticky,
    stickyTarget = tile.layout?.sticky
  if (stickyPivot || stickyTarget) {
    const pivot = stickyPivot ? sampleTrack(tl, index - 1, time) : prev,
      dest = stickyTarget ? sampleTrack(tl, index, time) : tile
    const dx = pivot.x - prev.x,
      dy = pivot.y - prev.y,
      progress = tile.sweep > 0 ? bounded(clamped / tile.sweep, 0, 1) : 1
    for (const p of result) {
      p.x += dx
      p.y += dy
    }
    result[1].x += (dest.x - tile.x - dx) * progress
    result[1].y += (dest.y - tile.y - dy) * progress
  }
  if (ending) {
    result[0].fixed = false
    result[1].fixed = true
  }
  return result
}
interface FreeCell {
  x: number
  y: number
  kind: 'normal' | 'twirl' | 'empty'
}
interface FreeArea {
  duration: number
  outTime: number
  outEase: string
  cells: FreeCell[]
}
interface FreeState {
  index: number
  beat: number
  x: number
  y: number
  angle: number
  direction: number
  fixedId: number
  movingId: number
  cells: FreeCell[]
}
function compileFreeArea(a: ChartAction, actions: ChartAction[], blocked: Set<string>): FreeArea {
  const size = a.size ?? [4, 4],
    off = a.positionOffset ?? [0, 0],
    duration = num(a.duration, 16)
  if (
    !Array.isArray(size) ||
    size.length !== 2 ||
    size.some((v) => !Number.isInteger(v) || v < 1 || v > 50) ||
    duration < 1 ||
    !Array.isArray(off) ||
    off.some((v) => !Number.isInteger(v))
  )
    blocked.add('FreeRoam · 격자 크기·위치·박수를 확인하세요.')
  const width = bounded(Math.floor(num(size[0], 4)), 1, 50),
    height = bounded(Math.floor(num(size[1], 4)), 1, 50)
  const ox = Math.trunc(num(off[0], 0)),
    oy = Math.trunc(num(off[1], 0)),
    cells: FreeCell[] = []
  const cellMap = new Map<string, FreeCell>()
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const cell: FreeCell = { x: i + ox, y: -j - oy, kind: 'normal' }
      cells.push(cell)
      cellMap.set([cell.x, cell.y].join(','), cell)
    }
  for (const action of actions) {
    if (action.eventType !== 'FreeRoamTwirl' && action.eventType !== 'FreeRoamRemove') continue
    const pos = action.position ?? [1, 0],
      range = action.eventType === 'FreeRoamRemove' ? (action.size ?? [1, 1]) : [1, 1]
    const kind = action.eventType === 'FreeRoamRemove' ? 'empty' : 'twirl'
    const w = bounded(Math.trunc(num(range[0], 1)), 1, width),
      h = bounded(Math.trunc(num(range[1], 1)), 1, height)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const cell = cellMap.get([num(pos[0], 1) + i, -num(pos[1], 0) - j].join(','))
        if (cell) cell.kind = kind
      }
  }
  if (cellMap.get('0,0')?.kind === 'empty' || !cellMap.has('0,0'))
    blocked.add('FreeRoam · 시작점이 유효한 격자에 포함되어야 합니다.')
  return {
    duration: Math.max(1, duration),
    outTime: bounded(num(a.outTime, 4), 0, Math.max(0, duration - 1)),
    outEase: a.outEase ?? 'InOutSine',
    cells,
  }
}
const roamStates = new WeakMap<Timeline, FreeState>()
export const resetFreeRoam = (tl: Timeline) => {
  roamStates.delete(tl)
}
function freeState(tl: Timeline, index: number, time: number) {
  const tile = tl.tiles[index],
    area = tile?.free,
    next = tl.tiles[index + 1]
  if (!area || !next || time < tile.time || time >= tile.time + next.wait) return
  let state = roamStates.get(tl)
  if (!state || state.index !== index) {
    state = {
      index,
      beat: tile.beat,
      x: tile.x,
      y: tile.y,
      angle: -next.angle - next.direction * next.sweep,
      direction: next.direction,
      fixedId: next.fixedId,
      movingId: next.movingId,
      cells: area.cells.map((c) => ({
        ...c,
        x: tile.x + c.x * next.radius,
        y: tile.y + c.y * next.radius,
      })),
    }
    roamStates.set(tl, state)
  }
  return state
}
export function sampleFreeRoam(tl: Timeline, index: number, time: number) {
  return freeState(tl, index, time)?.cells
}
function roamPlanets(tl: Timeline, index: number, time: number, state: FreeState): Planet[] {
  const tile = tl.tiles[index],
    next = tl.tiles[index + 1],
    area = tile.free!,
    beat = beatAt(tl.tempos, time)
  const arc = (state.angle + (beat - state.beat) * 180 * state.direction) * degree
  const endBeat = tile.beat + next.waitBeats
  const returnProgress = area.outTime > 0 ? ease(1 - (endBeat - beat) / area.outTime, area.outEase) : 0
  const x = state.x + (next.pivotX - state.x) * returnProgress,
    y = state.y + (next.pivotY - state.y) * returnProgress
  const resting = (-next.angle - next.direction * next.sweep) * degree
  const delta = Math.atan2(Math.sin(resting - arc), Math.cos(resting - arc))
  const theta = arc + delta * returnProgress
  return [
    { x, y, color: planetColors[state.fixedId], fixed: true },
    {
      x: x + next.radius * Math.cos(theta),
      y: y + next.radius * Math.sin(theta),
      color: planetColors[state.movingId],
      fixed: false,
    },
  ]
}
export function freeRoamTap(tl: Timeline, index: number, time: number): boolean {
  const state = freeState(tl, index, time)
  if (!state) return false
  const tile = tl.tiles[index],
    next = tl.tiles[index + 1],
    beat = beatAt(tl.tempos, time)
  if (beat >= tile.beat + next.waitBeats - tile.free!.outTime) return true
  const angle = state.angle + (beat - state.beat) * 180 * state.direction
  const snapped = Math.round(angle / 90) * 90
  // Overlap between the moving planet and one of the four adjacent free tiles.
  if (Math.abs(angle - snapped) > 26) return true
  const x = state.x + Math.round(Math.cos(snapped * degree)) * next.radius,
    y = state.y + Math.round(Math.sin(snapped * degree)) * next.radius
  const cell = state.cells.find(
    (c) => c.kind !== 'empty' && Math.abs(c.x - x) < 0.001 && Math.abs(c.y - y) < 0.001,
  )
  if (cell) {
    state.x = cell.x
    state.y = cell.y
    state.beat = beat
    state.angle = snapped + 180
    if (cell.kind === 'twirl') state.direction *= -1
    ;[state.fixedId, state.movingId] = [state.movingId, state.fixedId]
  }
  return true
}
