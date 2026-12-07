import type { ChartAction, Timeline, VisualEvent } from './chart'

export type HitKind = 'tap' | 'holdStart' | 'holdEnd'
export type SoundFiles = Record<string, Blob>
const on = (v: unknown) => v === true || v === 'Enabled'
const pathKey = (name: string) => name.replaceAll('\\', '/').toLowerCase()
const percent = (v: unknown, fallback: number) =>
  Number.isFinite(Number(v)) ? Math.min(200, Math.max(0, Number(v))) / 100 : fallback
function lastAt(events: VisualEvent[], t: number) {
  let lo = 0,
    hi = events.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (events[m].time <= t + 0.000001) lo = m + 1
    else hi = m
  }
  return lo - 1
}

/** Local sample bank and short synthesized substitutes for stock hitsound names. */
export class ChartSound {
  private custom = new Map<string, AudioBuffer>()
  private voices = new Map<string, AudioBuffer>()
  private plays: VisualEvent[]
  private hits: VisualEvent[]
  private holds: VisualEvent[]
  private next = 0
  private nodes = new Set<AudioBufferSourceNode>()
  private bus?: AudioNode
  private anchor = 0
  private position = 0
  private rate = 1
  constructor(
    private ctx: AudioContext,
    private chart: Timeline,
  ) {
    this.plays = chart.events.filter(
      (e) => e.action.eventType === 'PlaySound' && !on(e.action.editorOnly),
    )
    this.hits = chart.events.filter(
      (e) =>
        e.action.eventType === 'SetHitsound' &&
        (!e.action.gameSound || e.action.gameSound === 'Hitsound'),
    )
    this.holds = chart.events.filter((e) => e.action.eventType === 'SetHoldSound')
  }
  async decode(files: SoundFiles = {}) {
    for (const [name, blob] of Object.entries(files)) {
      const buffer = await this.ctx.decodeAudioData(await blob.arrayBuffer())
      this.custom.set(pathKey(name), buffer)
    }
  }
  start(bus: AudioNode, at: number, position: number, rate: number) {
    this.stop()
    this.bus = bus
    this.anchor = at
    this.position = position
    this.rate = rate
    const index = lastAt(this.plays, position - 0.00001) + 1
    this.next = index
    // Restore loops and the still-audible tails of file-based cues on seeks.
    for (let i = 0; i < index; i++) {
      const e = this.plays[i]
      const name = String(e.action.sound ?? e.action.hitsound ?? 'Kick')
      const age = position - e.time
      if (on(e.action.loop) || (this.custom.get(pathKey(name))?.duration ?? 0.4) > age)
        this.playEvent(e, at, age)
    }
    this.schedule()
  }
  schedule() {
    if (!this.bus) return
    const now = this.ctx.currentTime
    while (this.next < this.plays.length) {
      const e = this.plays[this.next]
      const at = this.anchor + (e.time - this.position) / this.rate
      if (at > now + 0.3) break
      this.playEvent(e, Math.max(at, now), Math.max(0, now - at) * this.rate)
      this.next++
    }
  }
  private playEvent(e: VisualEvent, at: number, age: number) {
    const a = e.action
    this.sound(
      String(a.sound ?? a.hitsound ?? 'Kick'),
      at,
      percent(a.volume ?? a.hitsoundVolume, 1),
      Number(a.pan) || 0,
      on(a.loop),
      age,
    )
  }
  hit(time: number, kind: HitKind, holdEndTime?: number) {
    const prefs: ChartAction | Record<string, any> =
      this.hits[lastAt(this.hits, time)]?.action || this.chart.settings
    const special = this.holds[lastAt(this.holds, time)]?.action
    const key = kind + 'Sound'
    if (kind !== 'tap' && special?.[key]) {
      this.sound(String(special[key]), this.ctx.currentTime, percent(special[key + 'Volume'], 1), 0)
    } else {
      const name = prefs.hitsound === 'Custom' ? prefs.customHitsound : prefs.hitsound
      this.sound(String(name ?? 'Click'), this.ctx.currentTime, percent(prefs.hitsoundVolume, 0.8), 0)
    }
    if (kind === 'holdStart' && special?.holdMidSound && holdEndTime !== undefined) {
      const beat = 60 / this.chart.tiles[this.chart.floorIndex[special.floor] ?? 0].bpm
      const delta = Number(special.holdMidSoundTiming || 0) * beat
      const mid = special.holdMidSoundTimingRelativeTo === 'End' ? holdEndTime - delta : time + delta
      if (mid >= time && mid < holdEndTime) {
        this.sound(
          String(special.holdMidSound),
          Math.max(this.ctx.currentTime, this.anchor + (mid - this.position) / this.rate),
          percent(special.holdMidSoundVolume, 1),
          0,
        )
      }
    }
  }
  private sound(name: string, at: number, volume: number, pan: number, loop = false, age = 0) {
    if (!this.bus || !volume || !name || /^(None|Disabled)$/i.test(name)) return
    const file = this.custom.get(pathKey(name))
    if (!file && /[./\\]/.test(name)) return
    let buffer = file ?? this.voices.get(name)
    if (!buffer) {
      buffer = this.makeVoice(name)
      if (this.voices.size < 100) this.voices.set(name, buffer)
    }
    if (!loop && age >= buffer.duration) return
    const source = this.ctx.createBufferSource()
    const level = this.ctx.createGain()
    const stereo = this.ctx.createStereoPanner()
    source.buffer = buffer
    source.loop = loop
    source.playbackRate.value = this.rate
    level.gain.value = volume
    stereo.pan.value = Math.max(-1, Math.min(1, pan / 100))
    source.connect(level).connect(stereo).connect(this.bus)
    this.nodes.add(source)
    source.onended = () => {
      source.disconnect()
      level.disconnect()
      stereo.disconnect()
      this.nodes.delete(source)
    }
    source.start(at, loop ? age % buffer.duration : age)
  }
  private makeVoice(name: string) {
    const rate = 24000
    const buffer = this.ctx.createBuffer(1, Math.ceil(rate * 0.33), rate)
    const data = buffer.getChannelData(0)
    const kick = /kick|bass|stomp/i.test(name),
      noise = /hat|snare|clap|shaker|hammer/i.test(name)
    const bell = /bell|ride|ice|chime|tambourine/i.test(name)
    let seed = 19
    for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0
    const pitch = kick ? 54 : bell ? 1150 + (seed % 620) : 620 + (seed % 920)
    const decay = kick ? 0.064 : bell ? 0.074 : noise ? 0.028 : 0.019
    let phase = 0,
      previous = 0
    for (let i = 0; i < data.length; i++) {
      const t = i / rate
      phase += (2 * Math.PI * (pitch + (kick ? 110 : 140) * Math.exp(-t / 0.018))) / rate
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      const white = seed / 2147483648 - 1
      const sample = noise
        ? (white - previous) * 0.65
        : Math.sin(phase) + (bell ? 0.3 * Math.sin(2.69 * phase) : 0)
      data[i] = 0.19 * Math.min(1, t / 0.0015) * Math.exp(-t / decay) * sample
      previous = white
    }
    return buffer
  }
  stop() {
    for (const node of this.nodes) {
      node.stop()
      node.disconnect()
    }
    this.nodes.clear()
    this.bus = undefined
  }
}
