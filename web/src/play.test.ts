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
    tempos: [{ time: 0, beat: 0, bpm: 120 }],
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
  it('uses 30, 45 and 60 degrees with separate high-tempo floors and chart scaling', () => {
    const limits = JudgmentSystem.windows({ bpm: 180, margin: 1 }, 'normal')
    expect(limits.perfect).toBeCloseTo(1 / 18)
    expect(limits.near).toBeCloseTo(1 / 12)
    expect(limits.outer).toBeCloseTo(1 / 9)
    for (const [difficulty, outer] of [['lenient', .091], ['normal', .065], ['strict', .040]] as const) {
      expect(JudgmentSystem.windows({ bpm: 1000, margin: 1 }, difficulty)).toEqual({ perfect:.025, near:.03, outer })
    }
    expect(JudgmentSystem.windows({ bpm: 180, margin: .5 }, 'normal').outer).toBeCloseTo(limits.outer / 2)
  })
  it('includes the exact boundary on either side of each grade', () => {
    const limits = JudgmentSystem.windows({ bpm: 120, margin: 1 }, 'normal')
    const grade = (ms: number) => JudgmentSystem.evaluate(ms / 1000, limits).label
    expect([-167, -166, -125, -83, 83, 125, 166, 167].map(grade)).toEqual(
      ['Too Early', 'Early', 'Early Perfect', 'Perfect', 'Perfect', 'Late Perfect', 'Late', 'Too Late'])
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
  it('credits the intended practice tile when its input arrives before the timeout tick', async () => {
    const { game } = await run()
    game.configure({ mode: 'practice' })
    game.tap(500)
    expect(game.view()).toMatchObject({ currentIndex: 2, misses: 1, hits: 1, judgment: 'Perfect', judgmentIndex: 2 })
  })
  it('lets a queued timestamped key settle after a main-thread stall and still expires absent input', async () => {
    const wall = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const { game, clock } = await run()
      clock.cursor = .3
      wall.mockReturnValue(1400)
      expect(game.view().state).toBe('playing')
      game.tap(55)
      expect(game.view()).toMatchObject({ hits: 1, misses: 0, judgment: 'Perfect' })
      wall.mockReturnValue(1800)
      clock.cursor = .8
      game.view()
      wall.mockReturnValue(1840)
      expect(game.view()).toMatchObject({ state: 'failed', judgmentIndex: 2 })
    } finally { wall.mockRestore() }
  })
  it('rejects an actually late stamp even when frame recovery is active', async () => {
    const { game } = await run()
    game.tap(200)
    expect(game.view()).toMatchObject({ state: 'failed', hits: 0, judgment: 'Too Late', judgmentIndex: 1 })
  })
  it('recovers from a stray early tap and applies overload for repeated extra taps', async () => {
    const { game } = await run()
    game.tap(0)
    game.tap(100)
    expect(game.view()).toMatchObject({ currentIndex: 1, state: 'playing', judgment: 'Too Early', judgmentIndex: 2 })
    game.tap(500)
    expect(game.view()).toMatchObject({ currentIndex: 2, hits: 2 })
    game.tap(540)
    game.tap(560)
    expect(game.view()).toMatchObject({ state: 'failed', judgment: 'Overload', judgmentIndex: 3 })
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
