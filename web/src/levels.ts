import { compileChart, parseChart, type Timeline } from './chart'

export interface Level {
  id: string
  title: string
  artist: string
  difficulty: string
  color: number
  raw: string
  audio?: Blob
  sounds?: Record<string, Blob>
  images?: Record<string, Blob>
  song?: 'First Light' | 'Switchback' | 'Afterimage'
  report?: string[]
  chartPath?: string
}
const specs = [
  {
    title: 'First Light',
    bpm: 100,
    difficulty: '입문',
    pattern: [0, 0, 0, 0, 45, 45, 0, 0, 0, 0, -45, -45, 0, 0, 0, 0],
  },
  {
    title: 'Switchback',
    bpm: 128,
    difficulty: '중급',
    pattern: [0, 45, 0, -45, 0, 90, 45, 0, -45, -90, -45, 0, 45, 45, 0, 0],
  },
  {
    title: 'Afterimage',
    bpm: 154,
    difficulty: '고급',
    pattern: [0, 60, 120, 60, 0, -60, 0, 30, 90, 30, -30, -90, -30, 0, 45, 0],
  },
] as const
export const builtins: Level[] = specs.map((s, i) => {
  const angles: number[] = Array.from({ length: 8 }, () => 0)
  for (let k = 0; k < 4 + i; k++) angles.push(...s.pattern)
  const actions: Record<string, unknown>[] = [{ floor: 24, eventType: 'Checkpoint' }]
  if (i === 1) actions.push({ floor: 40, eventType: 'Twirl' }, { floor: 56, eventType: 'Twirl' })
  if (i === 2)
    actions.push(
      { floor: 40, eventType: 'SetSpeed', speedType: 'Multiplier', bpmMultiplier: 1.15 },
      { floor: 72, eventType: 'Twirl' },
    )
  return {
    id: 'builtin-' + i,
    title: s.title,
    artist: 'Duotone Studio',
    difficulty: s.difficulty,
    color: i,
    song: s.title,
    raw: JSON.stringify({
      angleData: angles,
      settings: {
        version: 13,
        song: s.title,
        artist: 'Duotone Studio',
        bpm: s.bpm,
        offset: 0,
        countdownTicks: 4,
        trackColor: ['cdc1dd', 'afd6cd', 'd1b5e5'][i],
      },
      actions,
      decorations: [],
    }),
  }
})
const cache = new WeakMap<Level, Timeline>()
export function cacheTimeline(level: Level, t: Timeline) {
  cache.set(level, t)
}
export function timeline(level: Level) {
  let data = cache.get(level)
  if (!data) {
    data = compileChart(parseChart(level.raw))
    cache.set(level, data)
  }
  return data
}
export function formatTime(value: number) {
  const s = Math.max(0, Math.floor(value))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}
export function cover(canvas: HTMLCanvasElement, variant: number) {
  const g = canvas.getContext('2d')
  if (!g) return
  canvas.width = canvas.height = 256
  const index = Math.abs(variant) % 3
  const sky = g.createLinearGradient(0, 0, 100, 256)
  const palette = [['#34253e', '#da6c67'], ['#103b44', '#096e69'], ['#31234e', '#9362a1']][index]
  sky.addColorStop(0, palette[0])
  sky.addColorStop(1, palette[1])
  g.fillStyle = sky
  g.fillRect(0, 0, 256, 256)
  if (index === 0) {
    const sun = g.createLinearGradient(0, 30, 0, 178)
    sun.addColorStop(0, '#fff1bb')
    sun.addColorStop(1, '#ff855e')
    g.fillStyle = sun
    g.beginPath()
    g.arc(164, 113, 77, 0, Math.PI * 2)
    g.fill()
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? '#6d4154' : '#97586a'
      g.fillRect(0, 139 + i * 9, 256, 1 + i * 0.58)
    }
  } else if (index === 1) {
    g.lineJoin = 'bevel'
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = i === 4 ? '#ffddb2' : i % 2 ? '#66ddbd' : '#219b91'
      g.lineWidth = i === 4 ? 7 : 3
      g.beginPath()
      g.moveTo(-25, 198 + i * 9)
      g.lineTo(95, 56 + i * 9)
      g.lineTo(145, 119 + i * 9)
      g.lineTo(272, -21 + i * 9)
      g.stroke()
    }
  } else {
    for (let i = 0; i < 12; i++) {
      g.strokeStyle = ['#feb77e', '#ce8dd8', '#ee7d9c'][i % 3]
      g.lineWidth = 2 + i * 0.24
      g.beginPath()
      g.ellipse(171 - i * 3, 88 + i * 3, 30 + i * 7, 15 + i * 6, -.53, 0, Math.PI * 2)
      g.stroke()
    }
  }
  const shade = g.createLinearGradient(0, 140, 0, 256)
  shade.addColorStop(0, 'transparent')
  shade.addColorStop(1, '#151527ac')
  g.fillStyle = shade
  g.fillRect(0, 140, 256, 116)
}
