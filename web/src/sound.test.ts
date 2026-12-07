import { describe, expect, it, vi } from 'vitest'
import { ChartSound } from './sound'
import type { Timeline, VisualEvent } from './chart'

const event = (time: number, eventType: string, fields: Record<string, unknown>): VisualEvent => ({
  action: { floor: 0, eventType, ...fields },
  time,
  end: time,
  beat: 0,
  endBeat: 0,
  from: 0,
  to: 0,
  gap: 1,
})

// AudioContext stand-in retains native scheduling arguments without needing
// wall-clock sleeps or a physical sound device.
function fixture(events: VisualEvent[]) {
  const sources: {
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    loop: boolean
    buffer: unknown
  }[] = []
  const nativeNode = () => ({ connect: vi.fn((target: unknown) => target), disconnect: vi.fn() })
  const buffer = { duration: 1, getChannelData: () => new Float32Array(100) }
  const context = {
    currentTime: 0,
    decodeAudioData: vi.fn(async () => buffer),
    createBuffer: () => buffer,
    createBufferSource: () => {
      const source = {
        ...nativeNode(),
        start: vi.fn(),
        stop: vi.fn(),
        loop: false,
        buffer: null,
        playbackRate: { value: 1 },
      }
      sources.push(source)
      return source
    },
    createGain: () => ({ ...nativeNode(), gain: { value: 1 } }),
    createStereoPanner: () => ({ ...nativeNode(), pan: { value: 0 } }),
  }
  const chart = { events, settings: {}, tiles: [{ bpm: 120 }], floorIndex: [0] } as unknown as Timeline
  return { engine: new ChartSound(context as unknown as AudioContext, chart), sources, context, buffer }
}
describe('local chart audio', () => {
  it('schedules a file cue at its audio timestamp, honoring pitch and loop offsets on seek', async () => {
    const { engine, sources, buffer } = fixture([
      event(2, 'PlaySound', { sound: 'fx/Bell.wav', loop: 'Enabled', volume: 30, pan: 80 }),
    ])
    await engine.decode({ 'FX\\bell.wav': new Blob(['x']) })
    engine.start({} as AudioNode, 4, 4.5, 1.5)
    expect(sources[0].buffer).toBe(buffer)
    expect(sources[0].loop).toBe(true)
    expect(sources[0].start).toHaveBeenCalledWith(4, 0.5)
    engine.stop()
    expect(sources[0].stop).toHaveBeenCalled()
  })
  it('respects silent sound changes and skips editor-only events', async () => {
    const { engine, sources } = fixture([
      event(0, 'SetHitsound', { hitsound: 'None' }),
      event(0, 'PlaySound', { sound: 'Kick', editorOnly: 'Enabled' }),
      event(0.2, 'SetHitsound', { hitsound: 'Clap' }),
      event(0.3, 'SetHoldSound', {
        holdStartSound: 'Kick',
        holdMidSound: 'Hat',
        holdMidSoundTiming: 1,
        holdEndSound: 'None',
      }),
    ])
    engine.start({} as AudioNode, 0, 0, 1)
    engine.hit(0.1, 'tap')
    expect(sources).toHaveLength(0)
    engine.hit(0.25, 'tap')
    engine.hit(0.4, 'holdStart', 1)
    engine.hit(1, 'holdEnd')
    expect(sources).toHaveLength(3)
    expect(sources[2].start).toHaveBeenCalledWith(0.9, 0)
  })
})
