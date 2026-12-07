import type { Timeline } from './chart'
import { builtins, timeline } from './levels'
import { synthesizeSong, type SongName } from './music'
import { ChartSound, type HitKind, type SoundFiles } from './sound'

export interface LevelAudio {
  song?: SongName
  audio?: Blob
  sounds?: SoundFiles
}
interface ClockSegment {
  contextTime: number
  chartTime: number
  rate: number
}
const bundledSongs = import.meta.glob<string>('./tracks/*.ogg', {
  eager: true,
  query: '?url',
  import: 'default',
})

async function builtInAudio(context: AudioContext, song: SongName, chart: Timeline) {
  const level = builtins.find((item) => item.song === song)
  const file = './tracks/' + song.toLowerCase().replaceAll(' ', '-') + '.ogg'
  if (level && timeline(level) === chart && bundledSongs[file]) {
    const response = await fetch(bundledSongs[file])
    if (!response.ok) throw Error('내장 음원을 열 수 없습니다.')
    return context.decodeAudioData(await response.arrayBuffer())
  }
  return synthesizeSong(song, chart)
}

export class AudioEngine {
  onInterrupted?: () => void
  private ctx?: AudioContext
  private master?: GainNode
  private bus?: GainNode
  private source?: AudioBufferSourceNode
  private origin = 0
  private chartTime = 0
  private clockSegments: ClockSegment[] = []
  rate = 1
  private level = 0.8
  private cache?: { chart: Timeline; blob?: Blob; song?: SongName; buffer: Promise<AudioBuffer> }
  private guide?: Timeline
  private nextCue = 1
  private bank?: { chart: Timeline; files?: SoundFiles; sounds: ChartSound; ready: Promise<void> }

  async prepare(chart: Timeline, asset: LevelAudio): Promise<AudioBuffer | null> {
    // Create/resume synchronously in the initiating click or key event.
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.ctx.onstatechange = () => {
        if (this.ctx?.state !== 'running' && this.bus) this.onInterrupted?.()
      }
      this.master = this.ctx.createGain()
      this.master.gain.value = this.level
      this.master.connect(this.ctx.destination)
    }
    await this.ctx.resume()
    if (this.bank?.chart !== chart || this.bank.files !== asset.sounds) {
      const sounds = new ChartSound(this.ctx, chart)
      const ready = sounds.decode(asset.sounds)
      const bank = (this.bank = { chart, files: asset.sounds, sounds, ready })
      try {
        await ready
      } catch (error) {
        if (this.bank === bank) this.bank = undefined
        throw error
      }
    } else await this.bank.ready
    if (!asset.audio && !asset.song) return null
    if (this.cache?.chart === chart && this.cache.blob === asset.audio && this.cache.song === asset.song)
      return this.cache.buffer
    const context = this.ctx
    const buffer = asset.audio
      ? asset.audio.arrayBuffer().then((data) => context.decodeAudioData(data))
      : builtInAudio(context, asset.song!, chart)
    this.cache = { chart, blob: asset.audio, song: asset.song, buffer }
    try {
      return await buffer
    } catch (error) {
      if (this.cache?.buffer === buffer) this.cache = undefined
      throw error
    }
  }

  setVolume(level: number) {
    this.level = Math.max(0, Math.min(1, level))
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.008)
  }

  start(
    chart: Timeline,
    buffer: AudioBuffer | null,
    time: number,
    rate: number,
    ticks: number,
    firstTarget: number,
    beat: number,
    continuity = false,
  ) {
    const ctx = this.ctx!
    const transition = continuity && this.bus ? Math.max(ctx.currentTime, this.origin) : undefined
    const segments = transition === undefined ? [] : this.clockSegments.slice(-8)
    if (transition !== undefined) time = this.chartTime + (transition - this.origin) * this.rate
    this.stop()
    const bus = ctx.createGain()
    bus.connect(this.master!)
    this.bus = bus
    this.origin = transition ?? ctx.currentTime + 0.035
    this.chartTime = time
    this.rate = rate
    this.clockSegments = [...segments, { contextTime: this.origin, chartTime: time, rate }]
    this.bank?.sounds.start(bus, this.origin, time, rate)
    if (buffer && time < buffer.duration) {
      const source = ctx.createBufferSource()
      const musicVolume = ctx.createGain()
      musicVolume.gain.value = Math.max(0, Math.min(2, chart.volume))
      source.buffer = buffer
      source.playbackRate.value = rate
      source.connect(musicVolume).connect(bus)
      source.start(this.origin + Math.max(0, -time / rate), Math.max(0, time))
      this.source = source
    }
    if (!buffer) {
      this.guide = chart
      let lo = 1,
        hi = chart.tiles.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (chart.tiles[mid].time < time) lo = mid + 1
        else hi = mid
      }
      this.nextCue = lo
      this.scheduleGuide()
    }
    for (let i = ticks; i >= 1; i--) {
      const target = firstTarget - i * beat
      if (target >= time - 0.00001)
        this.click(this.origin + (target - time) / rate, i === 1 ? 940 : 650, 0.18)
    }
  }

  /** Convert DOM event.timeStamp into the position reaching the speakers. */
  time(stamp = performance.now()) {
    const ctx = this.ctx
    if (!ctx || !this.bus) return this.chartTime
    const timestamp = ctx.getOutputTimestamp?.()
    let contextTime: number
    if (
      ctx.state === 'running' &&
      timestamp?.contextTime !== undefined &&
      timestamp.performanceTime &&
      performance.now() - timestamp.performanceTime < 1000
    ) {
      contextTime = timestamp.contextTime + (stamp - timestamp.performanceTime) / 1000
    } else {
      contextTime =
        ctx.currentTime -
        (ctx.outputLatency || ctx.baseLatency || 0) +
        (stamp - performance.now()) / 1000
    }
    // Audio already in the output device still belongs to the previous rate.
    // Project each event against the segment that actually reached the speaker.
    for (let i = this.clockSegments.length - 1; i >= 0; i--) {
      const segment = this.clockSegments[i]
      if (contextTime >= segment.contextTime)
        return segment.chartTime + (contextTime - segment.contextTime) * segment.rate
    }
    return this.clockSegments[0]?.chartTime ?? this.chartTime
  }

  scheduleGuide() {
    this.bank?.sounds.schedule()
    if (!this.guide || !this.ctx) return
    const now = this.ctx.currentTime
    while (this.nextCue < this.guide.tiles.length) {
      const when = this.origin + (this.guide.tiles[this.nextCue].time - this.chartTime) / this.rate
      if (when > now + 0.23) break
      if (when >= now - 0.01) this.click(Math.max(now, when), this.nextCue % 4 === 1 ? 880 : 660, 0.17)
      this.nextCue++
    }
  }

  hit(time: number, kind: HitKind, holdEnd?: number) {
    this.bank?.sounds.hit(time, kind, holdEnd)
  }

  private click(at: number, frequency: number, volume: number) {
    if (!this.bus || !this.ctx) return
    const oscillator = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    oscillator.frequency.setValueAtTime(frequency, at)
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.65, at + 0.045)
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(volume, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.052)
    oscillator.connect(env).connect(this.bus)
    oscillator.start(at)
    oscillator.stop(at + 0.055)
    oscillator.onended = () => {
      oscillator.disconnect()
      env.disconnect()
    }
  }

  stop() {
    if (this.bus) this.chartTime = this.time()
    this.bank?.sounds.stop()
    this.source?.stop()
    this.source?.disconnect()
    this.source = undefined
    this.bus?.disconnect()
    this.bus = undefined
    this.guide = undefined
  }
}
