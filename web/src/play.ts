import { acceptsKey, gameplayStroke, savedBindings, type KeyBindings } from './keybindings'
import { beatAt, freeRoamTap, resetFreeRoam, type Timeline } from './chart'
import { AudioEngine, type LevelAudio } from './audio'

export type Mode = 'normal' | 'practice'
export type Difficulty = 'lenient' | 'normal' | 'strict'
export type PlayState = 'ready' | 'loading' | 'countdown' | 'playing' | 'paused' | 'failed' | 'complete'
export type Judgment =
  | 'Too Early'
  | 'Early'
  | 'Early Perfect'
  | 'Perfect'
  | 'Late Perfect'
  | 'Late'
  | 'Too Late'
  | 'Overload'
  | 'Miss'
type Target = Timeline['tiles'][number]

export interface PlaySettings extends KeyBindings {
  mode: Mode
  difficulty: Difficulty
  speed: number
  inputOffsetMs: number
  visualOffsetMs: number
  volume: number
  hitSound: boolean
}
export const defaultSettings: PlaySettings = {
  mode: 'normal',
  difficulty: 'normal',
  speed: 1,
  inputOffsetMs: 0,
  visualOffsetMs: 0,
  volume: 0.8,
  hitSound: true,
  ...savedBindings(),
}
export interface PlayView {
  state: PlayState
  mode: Mode
  time: number
  visualTime: number
  currentIndex: number
  nextIndex: number
  countdown: number
  progress: number
  accuracy: number
  meanErrorMs: number
  lastErrorMs: number | null
  judgment: Judgment | ''
  judgmentIndex: number
  combo: number
  maxCombo: number
  misses: number
  hits: number
  judgments: number
  checkpointIndex: number
  holdRemaining: number
  multitapRemaining: number
  checkpointUsed: boolean
}

// Thresholds are chart seconds. Real-time minima are converted using playback rate.
const minimumOuter = { lenient: 0.091, normal: 0.065, strict: 0.040 }
const dispatchGrace = 0.038
export class JudgmentSystem {
  static windows(tile: Pick<Target, 'bpm' | 'margin'>, difficulty: Difficulty, rate = 1) {
    return {
      perfect: Math.max(10 / tile.bpm, 0.025 * rate) * tile.margin,
      near: Math.max(15 / tile.bpm, 0.030 * rate) * tile.margin,
      outer: Math.max(20 / tile.bpm, minimumOuter[difficulty] * rate) * tile.margin,
    }
  }
  static evaluate(error: number, limits: ReturnType<typeof JudgmentSystem.windows>): { label: Judgment; success: boolean; score: number } {
    const distance = Math.abs(error)
    if (distance <= limits.perfect + 1e-9) return { label: 'Perfect', success: true, score: 1 }
    if (distance <= limits.near + 1e-9)
      return { label: error < 0 ? 'Early Perfect' : 'Late Perfect', success: true, score: 0.93 }
    if (distance <= limits.outer + 1e-9)
      return { label: error < 0 ? 'Early' : 'Late', success: true, score: 0.67 }
    return { label: error < 0 ? 'Too Early' : 'Too Late', success: false, score: 0 }
  }
}

const freshStats = () => ({
  judgmentIndex: 0,
  hits: 0,
  misses: 0,
  combo: 0,
  maxCombo: 0,
  points: 0,
  signedError: 0,
  samples: 0,
  judgment: '' as Judgment | '',
  lastErrorMs: null as number | null,
})

export class GameEngine {
  private timeline?: Timeline
  private asset: LevelAudio = {}
  private buffer: AudioBuffer | null = null
  private revision = 0
  private state: PlayState = 'ready'
  private currentIndex = 0
  private stats = freshStats()
  private checkpoint = { index: 0, stats: freshStats() }
  private usedCheckpoint = false
  private partial = new Map<string, number>()
  private hold?: { token: string | null; end: number }
  private frozenTime = 0
  private leadEnd = 0
  private countdownBeat = 0.5
  private firstTarget = 0
  private countdownTicks = 0
  private settings: PlaySettings = { ...defaultSettings, keys: [...defaultSettings.keys] }
  private overload = 0
  private overloadBeat = 0
  private lastPollWall = 0
  private lastPollSong = 0
  private deferUntil = 0
  private deferFrom = 0
  private timer?: ReturnType<typeof setInterval>
  private binding?: InputManager
  onchange?: (view: PlayView) => void
  constructor(private audio = new AudioEngine()) {
    this.audio.onInterrupted = () => this.pause()
  }

  configure(settings: Partial<PlaySettings>) {
    const oldSpeed = this.settings.speed
    this.settings = { ...this.settings, ...settings }
    this.settings.speed = Math.max(0.25, Math.min(3, this.settings.speed))
    this.audio.setVolume(this.settings.volume)
    if (this.active && this.settings.speed !== oldSpeed) {
      const now = this.audio.time()
      this.transport(now, this.state === 'countdown' ? this.countdownTicks : 0, true)
    }
  }
  get active() {
    return this.state === 'playing' || this.state === 'countdown'
  }
  acceptsKey(code: string) {
    return acceptsKey(code, this.settings)
  }
  private get rate() {
    return this.settings.speed * (this.timeline?.pitch || 1)
  }
  bindInput(surface: HTMLElement) {
    this.binding?.destroy()
    this.binding = new InputManager(this, surface)
    return () => this.binding?.destroy()
  }
  load(chart: Timeline, asset: LevelAudio = {}) {
    this.reset()
    this.timeline = chart
    this.asset = asset
    this.buffer = null
    this.frozenTime = chart.tiles[0]?.time ?? 0
    this.notify()
  }
  private reset() {
    this.revision++
    if (this.timeline) resetFreeRoam(this.timeline)
    this.endTransport()
    this.binding?.clear()
    this.currentIndex = 0
    this.stats = freshStats()
    this.overload = 0
    this.overloadBeat = 0
    this.checkpoint = { index: 0, stats: freshStats() }
    this.usedCheckpoint = false
    this.partial.clear()
    this.hold = undefined
    this.state = 'ready'
    this.frozenTime = this.timeline?.tiles[0]?.time ?? 0
  }
  stop() {
    this.reset()
    this.notify()
  }
  async start() {
    this.reset()
    await this.begin(false)
  }
  async restart() {
    await this.start()
  }
  async fromCheckpoint() {
    if (!this.checkpoint.index) return this.start()
    const saved = this.checkpoint
    this.reset()
    this.checkpoint = saved
    this.currentIndex = saved.index
    this.stats = { ...saved.stats }
    this.usedCheckpoint = true
    const tile = this.timeline!.tiles[saved.index]
    if (tile.hold) this.hold = { token: null, end: tile.time + tile.hold }
    await this.begin(true)
  }
  private async begin(checkpoint: boolean) {
    const chart = this.timeline
    if (!chart || chart.tiles.length < 2) throw new Error('플레이할 타일이 필요합니다.')
    if (chart.blockers.length) throw new Error('타이밍 호환성 보고서를 확인해 주세요.')
    const ticket = this.revision
    this.state = 'loading'
    this.notify()
    try {
      const prepared = await this.audio.prepare(chart, this.asset)
      if (ticket !== this.revision) return
      if (typeof document !== 'undefined' && document.hidden) {
        this.stop()
        return
      }
      this.buffer = prepared
      const next = chart.tiles[this.currentIndex + 1]
      this.countdownBeat = 60 / next.bpm
      this.firstTarget = next.time
      const ticks = checkpoint ? 2 : Math.max(0, Math.min(32, Math.floor(chart.countdownTicks)))
      this.countdownTicks = ticks
      const base = next.time - Math.max(ticks * this.countdownBeat, 0.23 * this.rate)
      const start = checkpoint ? base : Math.min(base, 0)
      this.leadEnd = ticks ? next.time - Math.min(this.countdownBeat * 0.72, 0.4 * this.rate) : start
      this.state = start < this.leadEnd ? 'countdown' : 'playing'
      this.transport(start, ticks)
      this.startTimer()
      this.notify()
    } catch (error) {
      if (ticket !== this.revision) return
      this.state = 'ready'
      this.endTransport()
      this.notify()
      throw error
    }
  }
  private transport(at: number, ticks = 0, continuity = false) {
    this.audio.start(
      this.timeline!,
      this.buffer,
      at,
      this.rate,
      ticks,
      this.firstTarget,
      this.countdownBeat,
      continuity,
    )
  }
  private startTimer() {
    this.lastPollWall = performance.now()
    this.lastPollSong = this.audio.time()
    this.deferUntil = 0
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = setInterval(() => {
      this.audio.scheduleGuide()
      this.step()
    }, 24)
  }
  private endTransport() {
    this.audio.stop()
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
  }
  pause() {
    if (this.state === 'loading') {
      this.stop()
      return
    }
    if (this.state === 'paused') {
      this.revision++
      return
    }
    if (!this.active) return
    this.frozenTime = this.audio.time()
    this.endTransport()
    this.state = 'paused'
    if (this.hold) this.hold.token = null
    this.partial.clear()
    this.binding?.clear()
    this.notify()
  }
  async resume() {
    if (this.state !== 'paused') return
    const ticket = ++this.revision
    await this.audio.prepare(this.timeline!, this.asset)
    if (ticket !== this.revision || this.state !== 'paused') return
    this.state = this.frozenTime < this.leadEnd ? 'countdown' : 'playing'
    const ticksLeft =
      this.state === 'countdown'
        ? Math.max(0, Math.floor((this.firstTarget - this.frozenTime) / this.countdownBeat))
        : 0
    this.transport(this.frozenTime, ticksLeft)
    this.startTimer()
    this.notify()
  }
  private window(tile: Target) {
    return JudgmentSystem.windows(tile, this.settings.difficulty, this.rate)
  }
  private corrected(time: number) {
    return time - (this.settings.inputOffsetMs * this.rate) / 1000
  }

  tap(stamp = performance.now(), token = 'manual') {
    if (!this.active) return
    const eventTime = this.audio.time(stamp)
    if (eventTime < this.leadEnd && this.countdownTicks) return
    if (this.state === 'countdown') {
      this.state = 'playing'
    }
    const corrected = this.corrected(eventTime)
    const chart = this.timeline!
    if (this.settings.mode === 'practice') {
      // A valid hit on a later tile can arrive before the timeout callback for
      // an earlier one. Retire expired targets in chart order before judging it.
      const initial = this.currentIndex
      while (this.currentIndex + 2 < chart.tiles.length) {
        const expired = chart.tiles[this.currentIndex + 1]
        const following = chart.tiles[this.currentIndex + 2]
        if (corrected <= expired.time + this.window(expired).outer ||
            corrected < following.time - this.window(following).outer) break
        this.skipMiss()
      }
      if (this.currentIndex !== initial) this.notify()
    }
    if (this.hold) {
      if (this.hold.token === null) this.hold.token = token
      return
    }
    const next = chart.tiles[this.currentIndex + 1]
    if (!next) return
    if (freeRoamTap(chart, this.currentIndex, corrected)) return
    if (next.wait > 0 && corrected < chart.tiles[this.currentIndex].time + next.wait) return
    const error = corrected - next.time
    const result = JudgmentSystem.evaluate(error, this.window(next))
    if (!result.success) {
      if (result.label === 'Too Early') {
        // An input in the gap after an expired target cannot miss it twice.
        if (this.stats.judgment === 'Miss' && this.settings.mode === 'practice') return
        const beat = beatAt(chart.tempos, corrected)
        this.overload = Math.max(0, this.overload - 40 * Math.max(0, beat - this.overloadBeat)) + 50
        this.overloadBeat = beat
        const overloaded = this.overload >= 100
        if (overloaded) this.overload = 0
        this.mistake(overloaded ? 'Overload' : 'Too Early', error, false, eventTime, !overloaded)
      } else this.mistake(result.label, error, true, eventTime)
      return
    }
    // Simultaneous taps require distinct, overlapping physical controls.
    if (!this.partial.has(token)) this.partial.set(token, error)
    if (this.partial.size < (next.taps || 1)) {
      this.notify()
      return
    }
    const worst = [...this.partial.values()].reduce((a, b) => (Math.abs(a) > Math.abs(b) ? a : b))
    this.partial.clear()
    this.land(next, worst, token, eventTime)
  }
  private land(next: Target, error: number, token: string | null, eventTime: number) {
    const final = JudgmentSystem.evaluate(error, this.window(next))
    this.stats.hits++
    this.stats.combo++
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.stats.combo)
    this.stats.points += final.score
    this.record(final.label, error)
    this.currentIndex++
    if (next.hold > 0) this.hold = { token, end: next.time + next.hold }
    if (next.checkpoint && this.currentIndex < this.timeline!.tiles.length - 1)
      this.checkpoint = { index: this.currentIndex, stats: { ...this.stats } }
    if (this.settings.hitSound)
      this.audio.hit(
        next.time,
        next.hold > 0 ? 'holdStart' : token === null ? 'holdEnd' : 'tap',
        next.hold > 0 ? next.time + next.hold : undefined,
      )
    this.checkCompletion(eventTime)
    this.notify()
  }
  release(stamp: number, token: string) {
    this.partial.delete(token)
    if (!this.active || !this.hold || this.hold.token !== token) return
    const now = this.audio.time(stamp)
    this.hold = undefined
    const next = this.timeline!.tiles[this.currentIndex + 1]
    if (!next) {
      this.checkCompletion(now)
      this.notify()
      return
    }
    const error = this.corrected(now) - next.time
    const result = JudgmentSystem.evaluate(error, this.window(next))
    if (result.success) this.land(next, error, null, now)
    else this.mistake(result.label, error, true, now)
  }
  private record(judgment: Judgment, error: number | null) {
    this.stats.judgmentIndex = this.currentIndex + 1
    this.stats.judgment = judgment
    this.stats.lastErrorMs = error === null ? null : (error * 1000) / this.rate
    if (this.stats.lastErrorMs !== null) {
      this.stats.signedError += this.stats.lastErrorMs
      this.stats.samples++
    }
  }
  private mistake(label: Judgment, error: number | null, advance: boolean, eventTime: number, recoverable = false) {
    this.stats.misses++
    this.stats.combo = 0
    this.record(label, error)
    this.partial.clear()
    if (this.settings.mode === 'normal' && !recoverable) this.finish('failed', eventTime)
    else {
      if (advance) this.currentIndex++
      this.checkCompletion(eventTime)
    }
    this.notify()
  }
  private checkCompletion(time: number) {
    if (this.active && !this.hold && this.currentIndex >= this.timeline!.tiles.length - 1)
      this.finish('complete', time)
  }
  private finish(state: 'failed' | 'complete', now: number) {
    this.frozenTime = now
    this.endTransport()
    this.binding?.clear()
    this.hold = undefined
    this.state = state
  }
  private step() {
    if (!this.active) return
    const now = this.audio.time()
    if (this.state === 'countdown') {
      if (now < this.leadEnd) return
      this.state = 'playing'
      this.notify()
    }
    const wall = performance.now()
    if (wall - this.lastPollWall > 55) {
      // Give timestamped keys already queued during a long main-thread task
      // one dispatch interval. Never widen the accepted event-time window.
      this.deferFrom = this.lastPollSong
      this.deferUntil = wall + dispatchGrace * 1000
    }
    this.lastPollWall = wall
    this.lastPollSong = now
    const frontier = wall < this.deferUntil ? this.deferFrom : now
    const corrected = this.corrected(frontier) - dispatchGrace * this.rate
    const initial = this.currentIndex
    while (this.active) {
      const next = this.timeline!.tiles[this.currentIndex + 1]
      if (!next || corrected <= next.time + this.window(next).outer) break
      if (this.settings.mode === 'normal') {
        this.mistake('Miss', null, false, now)
        return
      }
      this.skipMiss()
    }
    if (initial !== this.currentIndex) {
      this.checkCompletion(now)
      this.notify()
    }
  }
  private skipMiss() {
    this.hold = undefined
    this.partial.clear()
    this.stats.misses++
    this.stats.combo = 0
    this.record('Miss', null)
    this.currentIndex++
  }
  private notify() {
    this.onchange?.(this.snapshot())
  }
  view(): PlayView {
    this.step()
    return this.snapshot()
  }
  private snapshot(): PlayView {
    const time = this.active ? this.audio.time() : this.frozenTime
    const s = this.stats
    const count = s.hits + s.misses
    const tiles = this.timeline?.tiles
    const next = tiles?.[this.currentIndex + 1]
    return {
      state: this.state,
      mode: this.settings.mode,
      time,
      visualTime: time + (this.settings.visualOffsetMs * this.rate) / 1000,
      currentIndex: this.currentIndex,
      nextIndex: this.currentIndex + 1,
      countdown:
        this.state === 'countdown'
          ? Math.min(
              this.countdownTicks,
              Math.max(1, Math.ceil((this.firstTarget - time) / this.countdownBeat - 0.04)),
            )
          : 0,
      progress: this.currentIndex / Math.max(1, (tiles?.length ?? 1) - 1),
      accuracy: count ? (s.points * 100) / count : 100,
      meanErrorMs: s.samples ? s.signedError / s.samples : 0,
      lastErrorMs: s.lastErrorMs,
      judgment: s.judgment,
      judgmentIndex: s.judgmentIndex,
      combo: s.combo,
      maxCombo: s.maxCombo,
      misses: s.misses,
      hits: s.hits,
      judgments: count,
      checkpointIndex: this.checkpoint.index,
      holdRemaining: this.hold ? Math.max(0, this.hold.end - this.corrected(time)) : 0,
      multitapRemaining: next ? Math.max(0, (next.taps || 1) - this.partial.size) : 0,
      checkpointUsed: this.usedCheckpoint,
    }
  }
}

export class InputManager {
  private pressed = new Set<string>()
  private abort = new AbortController()
  constructor(
    private game: GameEngine,
    surface: HTMLElement,
  ) {
    const options = { signal: this.abort.signal }
    const press = (token: string, stamp: number) => {
      if (this.pressed.has(token)) return
      this.pressed.add(token)
      this.game.tap(stamp, token)
    }
    const release = (token: string, stamp: number) => {
      if (this.pressed.delete(token)) this.game.release(stamp, token)
    }
    window.addEventListener(
      'keydown',
      (event) => {
        if (!game.active || !gameplayStroke(event)) return
        if (
          event.target instanceof Element &&
          event.target.closest('input, textarea, select, [contenteditable="true"], dialog[open]')
        )
          return
        event.preventDefault()
        if (!event.repeat && game.acceptsKey(event.code)) press(event.code, event.timeStamp)
      },
      options,
    )
    window.addEventListener('keyup', (event) => release(event.code, event.timeStamp), options)
    surface.addEventListener(
      'pointerdown',
      (event) => {
        if (
          !game.active ||
          event.button !== 0 ||
          (event.target instanceof Element &&
            event.target.closest('button, input, a, select, textarea, dialog'))
        )
          return
        event.preventDefault()
        surface.setPointerCapture?.(event.pointerId)
        press('p' + event.pointerId, event.timeStamp)
      },
      options,
    )
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      surface.addEventListener(type, (event) => release('p' + event.pointerId, event.timeStamp), options)
    }
    window.addEventListener(
      'blur',
      () => {
        game.pause()
        this.clear()
      },
      options,
    )
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          game.pause()
          this.clear()
        }
      },
      options,
    )
  }
  clear() {
    this.pressed.clear()
  }
  destroy() {
    this.abort.abort()
    this.clear()
  }
}
