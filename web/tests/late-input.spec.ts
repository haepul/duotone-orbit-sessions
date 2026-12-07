import { expect, test } from '@playwright/test'

test('a late R press queued during a stalled frame lands on the intended tile', async ({ page, context }) => {
  // Measure against the actual music source and speaker clock, independently of the game.
  await page.addInitScript(() => {
    const nativeStart = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && this.buffer.duration > 10) {
        Object.assign(window, { testMusic: { ctx: this.context, when: args[0] ?? 0 } })
      }
      nativeStart.apply(this, args)
    }
  })
  const session = await context.newCDPSession(page)
  await page.goto(process.env.DUOTONE_PLAY_URL || '/')
  await page.locator('#start').click()
  await page.waitForFunction(() => (window as any).testMusic?.ctx.getOutputTimestamp().performanceTime > 0)
  const target = await page.evaluate(() => {
    const music = (window as any).testMusic
    const output = music.ctx.getOutputTimestamp()
    const beat = output.performanceTime + 1000 * (music.when - output.contextTime)
    setTimeout(() => {
      // Keep a key event in the browser queue until after the ordinary miss deadline.
      const end = beat + 295
      while (performance.now() < end) { /* simulate an expensive frame */ }
    }, Math.max(0, beat - performance.now() - 30))
    return performance.timeOrigin + beat
  })
  await new Promise(resolve => setTimeout(resolve, Math.max(0, target + 135 - Date.now())))
  const key = { code: 'KeyR', key: 'r', windowsVirtualKeyCode: 82, timestamp: (target + 135) / 1000 }
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key })
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  await expect(page.locator('#tile-count')).toContainText('1 / 72')
  await expect(page.locator('#ms')).toHaveText(/^\+1\d\d ms$/)
  await expect(page.locator('#stage-state')).toHaveText('ON AIR')
  await expect(page.locator('.landing-label').first()).toContainText('Late Perfect')
})