import type { Timeline } from './chart'

export type SongName = 'First Light' | 'Switchback' | 'Afterimage'

// Original four-bar motifs. Each progression is voiced separately so the three
// songs keep their character even at similar chart tempos.
const scores = {
  'First Light': {
    roots: [50, 55, 47, 57],
    qualities: [0, 0, -1, 0],
    melody: [0, -1, 7, 12, 9, -1, 4, 2, 7, -1, 9, -1, 4, 2, -1, 7],
    bass: [0, -1, -1, 7, 0, -1, 12, -1],
    voice: 'sine',
    swing: 0.028,
  },
  Switchback: {
    roots: [43, 46, 48, 41],
    qualities: [-1, 0, -1, 0],
    melody: [0, 3, -1, 10, 7, -1, 12, 15, 14, -1, 7, 5, -1, 3, 7, -1],
    bass: [0, -1, 12, 0, -1, 7, 0, 10],
    voice: 'sawtooth',
    swing: 0.016,
  },
  Afterimage: {
    roots: [49, 45, 52, 47],
    qualities: [-1, 0, 0, 0],
    melody: [12, 7, -1, 3, 10, 7, -1, 15, 14, -1, 10, 7, 5, -1, 3, 7],
    bass: [0, 0, -1, 7, -1, 12, 7, -1],
    voice: 'triangle',
    swing: 0,
  },
} as const

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export async function synthesizeSong(name: SongName, chart: Timeline): Promise<AudioBuffer> {
  const score = scores[name]
  const end = Math.max(0.5, chart.duration + 0.9)
  const rate = 24000
  const ctx = new OfflineAudioContext(2, Math.ceil(end * rate), rate)
  const master = ctx.createDynamicsCompressor()
  master.threshold.value = -12
  master.ratio.value = 3
  master.connect(ctx.destination)
  const delay = ctx.createDelay(1.5)
  delay.delayTime.value = Math.min(1.5, 45 / chart.bpm)
  const echo = ctx.createGain()
  echo.gain.value = 0.21
  delay.connect(echo).connect(master)
  echo.connect(delay)

  function tone(
    at: number,
    note: number,
    length: number,
    level: number,
    type: OscillatorType,
    cutoff: number,
    pan = 0,
    wet = false,
    attack = 0.006,
  ) {
    if (at < 0 || at >= end) return
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    const filter = ctx.createBiquadFilter()
    const stereo = ctx.createStereoPanner()
    osc.type = type
    osc.frequency.value = hz(note)
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, at)
    filter.frequency.exponentialRampToValueAtTime(Math.max(140, cutoff * 0.2), at + length)
    stereo.pan.value = pan
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(level, at + Math.min(attack, length / 3))
    env.gain.exponentialRampToValueAtTime(0.0001, at + length)
    osc.connect(filter).connect(env).connect(stereo).connect(master)
    if (wet) stereo.connect(delay)
    osc.start(at)
    osc.stop(at + length + 0.01)
  }

  const noise = ctx.createBuffer(1, rate / 2, rate)
  const noiseData = noise.getChannelData(0)
  let seed = 8411
  for (let i = 0; i < noiseData.length; i++) {
    seed = (1664525 * seed + 1013904223) >>> 0
    noiseData[i] = seed / 2147483648 - 1
  }
  function percussion(at: number, kind: 'kick' | 'snare' | 'hat', accent: number) {
    if (at < 0 || at >= end) return
    const env = ctx.createGain()
    env.connect(master)
    if (kind === 'kick') {
      const kick = ctx.createOscillator()
      kick.frequency.setValueAtTime(148, at)
      kick.frequency.exponentialRampToValueAtTime(43, at + 0.075)
      env.gain.setValueAtTime(0.33 * accent, at)
      env.gain.exponentialRampToValueAtTime(0.0001, at + 0.32)
      kick.connect(env)
      kick.start(at)
      kick.stop(at + 0.33)
      return
    }
    const snare = kind === 'snare'
    const source = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    source.buffer = noise
    filter.type = snare ? 'bandpass' : 'highpass'
    filter.frequency.value = snare ? 2350 : 6800
    env.gain.setValueAtTime((snare ? 0.22 : 0.13) * accent, at)
    const duration = snare ? 0.15 : 0.066
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration)
    source.connect(filter).connect(env)
    source.start(at)
    source.stop(at + duration)
    if (snare) tone(at, 54, 0.08, 0.095 * accent, 'sine', 3000)
  }

  // Convert eighth notes against BPM boundaries, including changes that land
  // between eighth notes. The score and the targets share a song-time axis.
  const changes: { time: number; bpm: number }[] = []
  let bpm = chart.bpm
  chart.tiles.forEach((tile, i) => {
    if (i && tile.bpm !== bpm) {
      bpm = tile.bpm
      changes.push({ time: chart.tiles[i - 1].time, bpm })
    }
  })
  bpm = chart.bpm
  let change = 0
  let at = Math.max(0, chart.offset)
  for (let step = 0; at < end - 0.55; step++) {
    while (change < changes.length && changes[change].time <= at + 1e-7) bpm = changes[change++].bpm
    const beat = 60 / bpm
    const bar = Math.floor(step / 8)
    const part = Math.floor(bar / 2) % 4
    const root = score.roots[part]
    const pos = step % 8
    const t = at + (step % 2) * score.swing * beat
    const breakdown = bar % 16 === 10 || bar % 16 === 11
    if (pos === 0) {
      const chord = [0, score.qualities[part] === -1 ? 3 : 4, 7, 14]
      chord.forEach((degree, i) => {
        tone(t, root + degree + 12, beat * 4.3, 0.049, 'triangle', 2400, (i - 1.5) * 0.42, true, 0.085)
      })
    }
    if (
      !breakdown &&
      ((pos % 2 === 0 && (name === 'First Light' || pos % 4 === 0)) ||
        (pos === 5 && name !== 'First Light'))
    )
      percussion(t, 'kick', pos === 0 ? 1 : 0.78)
    if (!breakdown && (pos === 2 || pos === 6)) percussion(t, 'snare', 0.96)
    if (!breakdown || pos % 2 === 1) percussion(t, 'hat', pos % 2 ? 0.81 : 0.4)
    if (bar % 4 === 3 && pos === 7 && !breakdown) percussion(t + beat * 0.25, 'hat', 0.5)
    const bass = score.bass[pos]
    if (bass >= 0 && !breakdown) tone(t, root - 12 + bass, beat * 0.64, 0.2, 'triangle', 800)
    const degree = score.melody[step % score.melody.length]
    if (degree >= 0 && (bar > 0 || pos % 2 === 0)) {
      tone(
        t,
        root + 12 + degree + (bar % 16 >= 12 ? 12 : 0),
        beat * (breakdown ? 1.8 : 0.88),
        0.11,
        score.voice,
        name === 'Switchback' ? 1900 : 5500,
        pos % 4 < 2 ? -0.24 : 0.3,
        true,
      )
    }
    let remaining = 0.5
    while (change < changes.length && changes[change].time < at + (remaining * 60) / bpm) {
      const boundary = changes[change++]
      remaining -= (Math.max(0, boundary.time - at) * bpm) / 60
      at = Math.max(at, boundary.time)
      bpm = boundary.bpm
    }
    at += (remaining * 60) / bpm
  }
  // A quiet, pitched percussion line marks the chart's actual syncopations.
  chart.tiles
    .slice(1)
    .forEach((tile, i) =>
      tone(tile.time, i % 4 ? 82 : 86, 0.09, 0.066, 'sine', 6500, i % 2 ? 0.25 : -0.25),
    )
  return ctx.startRendering()
}
