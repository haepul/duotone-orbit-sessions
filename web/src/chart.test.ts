import { describe, it, expect } from 'vitest'
import {
  compileChart,
  decodePath,
  parseChart,
  samplePlanets,
  sampleTrack,
  sampleScene,
  sampleFreeRoam,
  freeRoamTap,
  resetFreeRoam,
  type ChartAction,
} from './chart'
const act = (floor: number, eventType: string, args: Record<string, unknown> = {}): ChartAction => ({
  floor,
  eventType,
  ...args,
})
const chart = (
  angleData: number[],
  actions: ChartAction[] = [],
  settings: Record<string, unknown> = {},
) => compileChart({ angleData, actions, settings: { bpm: 120, ...settings }, decorations: [] })
describe('ADOFAI file forms', () => {
  it('accepts BOM, comments, embedded newlines, trailing commas and preserves quoted punctuation', () => {
    const raw =
      '\ufeff{\n// legacy export\n"pathData":"R!D", "settings":{"song":"https://example/,]\n밤",}, /*x*/ "actions":[],}'
    const parsed = parseChart(raw)
    expect(parsed.angleData).toEqual([0, 999, 270])
    expect(parsed.settings.song).toEqual('https://example/,]\n밤')
  })
  it('decodes absolute and relative legacy directions and rejects unknown symbols', () => {
    expect(decodePath('RU5')).toEqual([0, 90, 162])
    expect(decodePath('R7')[1]).toBeCloseTo(360 / 7)
    expect(() => decodePath('R?')).toThrow()
    expect(() => parseChart('{"angleData":[null]}')).toThrow()
  })
})
describe('absolute musical timing and rotating geometry', () => {
  it('aligns the first straight hit with song offset, independently of playback pitch', () => {
    const t = chart([0, 0, 90], [], { offset: 375, pitch: 125, volume: 30, countdownTicks: 3 })
    expect(t.tiles.map((i) => i.time)).toEqual([-0.125, 0.375, 0.875, 1.125])
    expect(t).toMatchObject({ pitch: 1.25, volume: 0.3, countdownTicks: 3 })
  })
  it('uses signed turns, handles full rotations and leaves the song clock untouched at input', () => {
    expect(chart([0, 180]).tiles[2].sweep).toBe(360)
    expect(chart([0, 90], [act(1, 'Twirl')]).tiles[2].sweep).toBe(270)
    const t = chart([0, 0, 90])
    const p = samplePlanets(t, 1, 0.25)
    expect(p[0]).toMatchObject({ x: 1, y: 0, color: 'ice', fixed: true })
    expect(p[1].x).toBeCloseTo(1)
    expect(p[1].y).toBeCloseTo(-1)
    expect(samplePlanets(t, 1, 0.5)[1].x).toBeCloseTo(2)
    expect(samplePlanets(t, 2, 0.75)[1].y).toBeCloseTo(-1)
  })
  it('applies midspin without adding a hit or moving the physical orbit center', () => {
    const t = chart([0, 999, 270])
    expect(t.tiles).toHaveLength(3)
    expect(t.tiles[2]).toMatchObject({ floor: 3, sweep: 90, beat: 1.5 })
    const p = samplePlanets(t, 1, 0.25)
    expect(p[0].x).toBeCloseTo(0)
    expect(p[1].y).toBeCloseTo(1)
  })
  it('integrates tempo changes before and inside arcs including equal-time event order', () => {
    const t = chart(
      [0, 0, 0],
      [
        act(1, 'SetSpeed', { speedType: 'Bpm', beatsPerMinute: 150, angleOffset: 90 }),
        act(1, 'SetSpeed', { speedType: 'Multiplier', bpmMultiplier: 2, angleOffset: 90 }),
      ],
    )
    expect(t.tiles[2].time).toBeCloseTo(0.35)
    expect(t.tiles[3].time).toBeCloseTo(0.55)
    const half = samplePlanets(t, 1, 0.25)[1]
    expect(half.x).toBeCloseTo(1)
    expect(half.y).toBeCloseTo(-1)
  })
  it('applies pauses, hold revolutions, chord, radius, margin and checkpoint flags', () => {
    const t = chart(
      [0, 0, 0, 0],
      [
        act(1, 'Pause', { duration: 2 }),
        act(2, 'Hold', { duration: 1 }),
        act(2, 'ScaleRadius', { scale: 150 }),
        act(2, 'ScaleMargin', { scale: 60 }),
        act(3, 'Checkpoint'),
        act(3, 'Multitap'),
      ],
    )
    expect(t.tiles[2].time).toBe(1.5)
    expect(t.tiles[2].hold).toBe(1.5)
    expect(t.tiles[3]).toMatchObject({ time: 3, radius: 1.5, margin: 0.6, checkpoint: true, taps: 2 })
    expect(samplePlanets(t, 1, 0.5)[1].x).toBeCloseTo(0)
  })
  it('locates three equilateral planets and lands on the next tile after 120 degrees', () => {
    const t = chart([0, 0, 0], [act(1, 'MultiPlanet', { planets: 'ThreePlanets' })])
    const tile = t.tiles[2]
    expect(tile.sweep).toBe(120)
    expect(tile.time).toBeCloseTo(1 / 3)
    const p = samplePlanets(t, 1, tile.time)
    expect(p).toHaveLength(3)
    expect(p[1].x).toBeCloseTo(tile.x)
    expect(p[1].y).toBeCloseTo(tile.y)
    expect(Math.hypot(p[1].x - p[2].x, p[1].y - p[2].y)).toBeCloseTo(1)
    expect(samplePlanets(t, 2, tile.time)[0].color).toBe(p[1].color)
  })
  it('separates timing blockers from cosmetic limitations and ignores editor-only events', () => {
    const t = chart(
      [0, 0],
      [act(1, 'FutureGameplay'), act(1, 'AddParticle'), act(1, 'FakeEngine', { editorOnly: 'Enabled' })],
    )
    expect(t.blockers).toHaveLength(1)
    expect(t.blockers[0]).toContain('FutureGameplay')
    expect(t.warnings.join(' ')).toContain('AddParticle')
    expect(chart([0, 0], [act(1, 'AddDecoration', { hitbox: 'Kill' })]).blockers.join(' ')).toContain(
      '충돌',
    )
  })
})
describe('sampled events', () => {
  it('applies independent properties and starts overlapping transitions at their actual current value', () => {
    const t = chart(
      [0, 0, 0, 0],
      [
        act(1, 'MoveCamera', { zoom: 200, duration: 2 }),
        act(2, 'MoveCamera', { zoom: 100, duration: 1, angleOffset: 0 }),
        act(1, 'MoveTrack', {
          startTile: [0, 'ThisTile'],
          endTile: [0, 'ThisTile'],
          positionOffset: [4, 2],
          duration: 2,
        }),
      ],
    )
    expect(sampleScene(t, 0.5).zoom).toBeCloseTo(1.5)
    expect(sampleScene(t, 0.75).zoom).toBeCloseTo(1.25)
    expect(sampleTrack(t, 1, 0.5)).toMatchObject({ x: 3, y: -1 })
    expect(t.tiles[1]).toMatchObject({ x: 1, y: 0 })
    expect(sampleTrack(t, 2, 0.5)).toMatchObject({ x: 2, y: 0 })
  })
  it('expands tagged visual repetitions in beats and preserves event angle offsets', () => {
    const t = chart(
      [0, 0, 0, 0],
      [
        act(1, 'Flash', { eventTag: 'pulse', angleOffset: 90, duration: 0.5 }),
        act(1, 'RepeatEvents', { tag: 'pulse', repetitions: 2, interval: 1 }),
      ],
    )
    expect(t.events.map((e) => e.time)).toEqual([0.25, 0.75, 1.25])
    expect(sampleScene(t, 0.375).flashOpacity).toBeCloseTo(0.5)
  })
  it('permits grid motion, twirl and blocked cells and restores the orbit on restart', () => {
    const t = chart(
      [0, 0, 0],
      [
        act(1, 'FreeRoam', { size: [3, 3], duration: 8, outTime: 1 }),
        act(1, 'FreeRoamTwirl', { position: [1, 0] }),
        act(1, 'FreeRoamRemove', { position: [2, 0], size: [1, 2] }),
      ],
    )
    expect(t.blockers).toEqual([])
    expect(t.tiles[2].time).toBeCloseTo(4)
    expect(sampleFreeRoam(t, 1, 0.5)?.filter((c) => c.kind === 'empty')).toHaveLength(2)
    expect(freeRoamTap(t, 1, 0.5)).toBe(true)
    expect(samplePlanets(t, 1, 0.5)[0].x).toBeCloseTo(2)
    expect(samplePlanets(t, 1, 0.75)[1].y).toBeCloseTo(1)
    resetFreeRoam(t)
    expect(samplePlanets(t, 1, 0.5)[0].x).toBeCloseTo(1)
    expect(sampleFreeRoam(t, 1, 4)).toBeUndefined()
  })
})
