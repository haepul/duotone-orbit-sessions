import { afterEach, describe, expect, it, vi } from 'vitest'
import { AudioEngine } from './audio'
import type { Timeline } from './chart'
import { GameEngine, JudgmentSystem } from './play'

function sequence(times = [-0.5, 0, 0.5, 1]): Timeline {
  const tiles = times.map((time, floor) => ({
    time,
    floor,
    bpm: 120,
    sweep: 180,
    margin: 1,
    checkpoint: false,
    hold: 0,
    taps: 1,
    beat: floor,
    x: floor,
    y: 0,
    angle: 0,
    direction: 1,
    radius: 1,
    planets: 2,
    wait: 0,
    waitBeats: 0,
    color: '',
    rotationEase: 'Linear',
    markers: [],
    pivotX: floor,
    pivotY: 0,
    fixedId: floor % 2,
    movingId: 1 - (floor % 2),
    extraId: 2,
  }))
  return {
    tiles,
    blockers: [],
    duration: times.at(-1)!,
    countdownTicks: 0,
    bpm: 120,
    pitch: 1,
    volume: 1,
    offset: 0,
    warnings: [],
    events: [],
    tempos: [],
    settings: {},
    channels: {},
    trackEvents: [],
    sceneEvents: [],
    floorIndex: [],
  }
}
class TestAudio extends AudioEngine {
  cursor = 0
  starts = 0
  async prepare() {
    return null
  }
  start(_chart: Timeline, _buffer: AudioBuffer | null, time: number, rate: number) {
    this.cursor = time
    this.rate = rate
    this.starts++
  }
  time(stamp?: number) {
    return stamp === undefined ? this.cursor : stamp / 1000
  }
  stop() {}
}
const sessions: GameEngine[] = []
async function run(chart = sequence()) {
  const clock = new TestAudio()
  const game = new GameEngine(clock)
  sessions.push(game)
  game.load(chart)
  await game.start()
  return { clock, game }
}
afterEach(() => {
  sessions.splice(0).forEach((game) => game.stop())
  vi.unstubAllGlobals()
})

describe('angle- and tempo-based judgment', () => {
  it('reduces the window for fast and short turns, and honors the chart margin', () => {
    const window = (bpm: number, sweep: number, margin = 1) =>
      JudgmentSystem.window({ bpm, sweep, margin }, 'normal')
    expect(window(180, 180)).toBeLessThan(window(100, 180))
    expect(window(120, 45)).toBeLessThan(window(120, 180))
    expect(window(120, 180, 0.4)).toBeLessThan(window(120, 180))
  })
  it('distinguishes all seven signed input judgments', () => {
    expect([-1.1, -0.9, -0.4, 0, 0.4, 0.9, 1.1].map((x) => JudgmentSystem.evaluate(x, 1).label)).toEqual(
      ['Too Early', 'Very Early', 'Early Perfect', 'Perfect', 'Late Perfect', 'Very Late', 'Too Late'],
    )
  })
})

describe('audio-driven game loop', () => {
  it('cancels a pending audio decode if the app loses focus', async () => {
    const clock = new TestAudio()
    let resolve!: (data: null) => void
    vi.spyOn(clock, 'prepare').mockImplementation(
      () =>
        new Promise((res) => {
          resolve = res
        }),
    )
    const game = new GameEngine(clock)
    sessions.push(game)
    game.load(sequence())
    const pending = game.start()
    game.pause()
    resolve(null)
    await pending
    expect(game.view().state).toBe('ready')
    expect(clock.starts).toBe(0)
  })
  it('consumes input during a chart pause without advancing the next tile', async () => {
    const chart = sequence([-0.5, 0, 2])
    chart.tiles[2].wait = 1.5
    const { game } = await run(chart)
    game.tap(0)
    game.tap(800)
    expect(game.view()).toMatchObject({ currentIndex: 1, misses: 0 })
    game.tap(2000)
    expect(game.view()).toMatchObject({ state: 'complete', hits: 2 })
  })
  it('judges queued DOM timestamps without depending on drawn frames or rescheduling the song', async () => {
    const { game, clock } = await run()
    clock.cursor = 0.07
    game.tap(0)
    game.tap(502)
    game.tap(1000)
    expect(game.view()).toMatchObject({
      state: 'complete',
      currentIndex: 3,
      hits: 3,
      maxCombo: 3,
      accuracy: 100,
    })
    expect(clock.starts).toBe(1)
  })
  it('fails a missing normal input, and reconciles multiple skipped frames in practice', async () => {
    const { game, clock } = await run()
    clock.cursor = 1.5
    expect(game.view()).toMatchObject({ state: 'failed', misses: 1, judgment: 'Miss', currentIndex: 0 })
    game.configure({ mode: 'practice' })
    await game.restart()
    clock.cursor = 1.5
    expect(game.view()).toMatchObject({ state: 'complete', misses: 3, currentIndex: 3, accuracy: 0 })
  })
  it('accounts for a real-world input offset at altered playback speed', async () => {
    const { game, clock } = await run()
    game.configure({ speed: 1.5, inputOffsetMs: 80 })
    clock.cursor = 0.12
    game.tap(120)
    expect(game.view()).toMatchObject({ judgment: 'Perfect', lastErrorMs: 0 })
  })
  it('requires the hold owner to release on the ending tile', async () => {
    const chart = sequence()
    chart.tiles[1].hold = 0.5
    const { game } = await run(chart)
    game.tap(0, 'KeyZ')
    game.tap(500, 'KeyX')
    game.release(500, 'KeyX')
    expect(game.view().currentIndex).toBe(1)
    game.release(502, 'KeyZ')
    expect(game.view()).toMatchObject({ currentIndex: 2, hits: 2, judgment: 'Perfect' })
    game.tap(1000, 'KeyX')
    expect(game.view().state).toBe('complete')
  })
  it('detects early and omitted releases', async () => {
    const chart = sequence()
    chart.tiles[1].hold = 0.5
    const { game, clock } = await run(chart)
    game.tap(0, 'KeyZ')
    game.release(10, 'KeyZ')
    expect(game.view()).toMatchObject({ state: 'failed', judgment: 'Too Early' })
    await game.restart()
    game.tap(0, 'KeyZ')
    clock.cursor = 0.9
    expect(game.view()).toMatchObject({ state: 'failed', judgment: 'Miss' })
  })
  it('requires simultaneous distinct keys for multitaps', async () => {
    const chart = sequence()
    chart.tiles[1].taps = 2
    const { game } = await run(chart)
    game.tap(0, 'Z')
    game.tap(1, 'Z')
    game.release(4, 'Z')
    game.tap(8, 'X')
    expect(game.view()).toMatchObject({ hits: 0, multitapRemaining: 1 })
    game.tap(10, 'Z')
    expect(game.view()).toMatchObject({ hits: 1, judgment: 'Perfect' })
  })
  it('restores checkpoint stats and freezes paused time', async () => {
    const chart = sequence()
    chart.tiles[1].checkpoint = true
    const { game, clock } = await run(chart)
    game.tap(0)
    clock.cursor = 0.1
    game.pause()
    clock.cursor = 9
    game.tap(500)
    expect(game.view()).toMatchObject({ state: 'paused', time: 0.1, hits: 1 })
    await game.resume()
    clock.cursor = 0.9
    expect(game.view().state).toBe('failed')
    await game.fromCheckpoint()
    expect(game.view()).toMatchObject({ currentIndex: 1, hits: 1, misses: 0, checkpointUsed: true })
  })
  it('ignores pre-roll taps and uses the first absolute song timestamp', async () => {
    const chart = sequence()
    chart.countdownTicks = 4
    const { game, clock } = await run(chart)
    expect(game.view().countdown).toBe(4)
    game.tap(-1500)
    expect(game.view().hits).toBe(0)
    clock.cursor = 0
    game.tap(0)
    expect(game.view()).toMatchObject({ state: 'playing', hits: 1, judgment: 'Perfect' })
  })
})
