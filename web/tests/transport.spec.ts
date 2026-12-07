import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

async function setup(page: Page, offset: number) {
  // This page exercises the production importer-facing chart/audio contract
  // without a renderer. Read independent native source scheduling arguments to
  // decide when to send trusted Chrome keyboard events to InputManager.
  await page.route('**/transport-check', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<button id="start">Start</button><main id="field"></main>',
    }),
  )
  await page.goto('/transport-check')
  await page.evaluate(async (offsetMs) => {
    const { GameEngine } = await import('/src/play.ts')
    const { compileChart, parseChart } = await import('/src/chart.ts')
    const chart = compileChart(
      parseChart(
        JSON.stringify({
          angleData: [0, 0, 0],
          settings: { bpm: 100, offset: offsetMs, countdownTicks: 2, pitch: 110 },
          actions: [{ floor: 1, eventType: 'Checkpoint' }],
        }),
      ),
    )
    const win = window as any
    win.game = new GameEngine()
    win.chart = chart
    const startNative = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when = 0, position = 0, duration?: number) {
      if (this.buffer && this.buffer.duration >= 3) {
        win.source = { ctx: this.context, when, position, rate: this.playbackRate.value }
      }
      if (duration === undefined) startNative.call(this, when, position)
      else startNative.call(this, when, position, duration)
    }
    const samples = 4 * 8000
    const bytes = new ArrayBuffer(44 + samples * 2)
    const header = new DataView(bytes)
    const label = (p: number, s: string) =>
      [...s].forEach((c, i) => header.setUint8(p + i, c.charCodeAt(0)))
    label(0, 'RIFF')
    header.setUint32(4, 36 + samples * 2, true)
    label(8, 'WAVE')
    label(12, 'fmt ')
    header.setUint32(16, 16, true)
    header.setUint16(20, 1, true)
    header.setUint16(22, 1, true)
    header.setUint32(24, 8000, true)
    header.setUint32(28, 16000, true)
    header.setUint16(32, 2, true)
    header.setUint16(34, 16, true)
    label(36, 'data')
    header.setUint32(40, samples * 2, true)
    const pcm = new Int16Array(bytes, 44)
    for (const tile of chart.tiles.slice(1)) {
      const start = Math.round(tile.time * 8000)
      if (start >= 0)
        for (let i = 0; i < 240; i++)
          pcm[start + i] = 6000 * Math.sin((i * Math.PI) / 5) * Math.exp(-i / 60)
    }
    win.game.load(chart, { audio: new Blob([bytes], { type: 'audio/wav' }) })
    win.game.bindInput(document.querySelector('#field'))
    document.querySelector<HTMLButtonElement>('#start')!.onclick = () => void win.game.start()
  }, offset)
  await page.locator('#start').click()
  await page.waitForFunction(() => Boolean((window as any).source))
}
async function pressAtNativeTarget(page: Page, index: number) {
  await page.evaluate(async (index) => {
    const { source, chart } = window as any
    const target = source.when + (chart.tiles[index].time - source.position) / source.rate
    while (true) {
      const ts = source.ctx.getOutputTimestamp()
      const audible = ts.performanceTime
        ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000
        : source.ctx.currentTime - (source.ctx.outputLatency || source.ctx.baseLatency || 0)
      if (audible >= target - 0.006) break
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(1, Math.min(15, (target - audible) * 1000 - 4))),
      )
    }
  }, index)
  await page.keyboard.press(['', 'KeyR', 'ArrowDown', 'ShiftRight'][index])
}
for (const offset of [-225, 135]) {
  test(
    'decoded audio and trusted key timestamps align at offset ' + offset + ' ms',
    async ({ page }) => {
      await setup(page, offset)
      const jump = await page.evaluate(async () => {
        const g = (window as any).game
        await new Promise((r) => setTimeout(r, 125))
        const before = g.view().time
        g.configure({ speed: 1.25 })
        return g.view().time - before
      })
      expect(Math.abs(jump)).toBeLessThan(0.02)
      await pressAtNativeTarget(page, 1)
      const first = await page.evaluate(() => (window as any).game.view())
      expect(first).toMatchObject({ currentIndex: 1, hits: 1, misses: 0, checkpointIndex: 1 })
      expect(Math.abs(first.lastErrorMs)).toBeLessThan(90)
      await page.waitForFunction(() => (window as any).game.view().state === 'failed')
      await page.evaluate(() => (window as any).game.fromCheckpoint())
      await pressAtNativeTarget(page, 2)
      await pressAtNativeTarget(page, 3)
      const finish = await page.evaluate(() => (window as any).game.view())
      expect(finish).toMatchObject({ state: 'complete', hits: 3, misses: 0, checkpointUsed: true })
      expect(Math.abs(finish.lastErrorMs)).toBeLessThan(90)
    },
  )
}
