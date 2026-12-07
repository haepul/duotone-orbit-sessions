import { test, expect, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
const chart = (name: string, actions: unknown[] = []) =>
  JSON.stringify({
    pathData: 'RRR',
    settings: { version: 13, song: name, bpm: 160, offset: 500, countdownTicks: 2 },
    actions,
  })
async function importFile(page: Page, name: string, data: Buffer | string) {
  await page.locator('#import-open').click()
  await page
    .locator('#files')
    .setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: typeof data === 'string' ? Buffer.from(data) : data,
    })
  await expect(page.locator('#modal-title')).toHaveText('채보 호환성 보고서', { timeout: 10000 })
}
test('original tracks, transport, input settings and stored session', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('#tracklist button')).toHaveCount(3)
  await page.locator('#tracklist button').nth(1).click()
  await expect(page.locator('#trackname')).toHaveText('Switchback')
  await page.locator('#start').click()
  await expect(page.locator('#stage-state')).toHaveText('COUNT IN')
  const field = await page.locator('#field').boundingBox()
  expect(field!.width).toBe(page.viewportSize()!.width)
  expect(field!.height).toBeGreaterThan(page.viewportSize()!.height * .75)
  await page.locator('#start').click()
  await expect(page.locator('#stage-state')).toHaveText('PAUSED')
  await expect(page.locator('#tracklist')).toBeVisible()
  await page.locator('#again').click()
  await expect(page.locator('#stage-state')).toHaveText('MISSED', { timeout: 9000 })
  await page.locator('#records').click()
  await expect(page.locator('.record')).toContainText('Switchback')
  await page.locator('#close-modal').click()
  await page.locator('#settings').click()
  await expect(page.locator('#key-mode')).toHaveValue('all')
  await page.locator('#key-mode').selectOption('allow')
  await page.locator('#capture').click()
  await page.keyboard.press('b')
  await expect(page.locator('.keys')).toContainText('B')
  await page.locator('#inputOffsetMs').fill('37')
  await page.locator('#settings-ok').click()
  await page.reload()
  await page.locator('#settings').click()
  await expect(page.locator('#inputOffsetMs')).toHaveValue('37')
  await expect(page.locator('#key-mode')).toHaveValue('allow')
  await expect(page.locator('.keys')).toContainText('B')
  expect(errors).toEqual([])
})
test('ZIP worker opens real audio and a relative path, finishes practice and persists the track', async ({
  page,
}) => {
  await page.goto('/')
  const raw = JSON.parse(chart('ZIP Orbit'))
  raw.settings.songFilename = 'audio/Loop.wav'
  // A short original mono PCM tone uses the browser decoder as a real imported asset.
  const n = 16000,
    h = Buffer.alloc(44 + n * 2)
  h.write('RIFF')
  h.writeUInt32LE(36 + n * 2, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(8000, 24)
  h.writeUInt32LE(16000, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) h.writeInt16LE(Math.round(2000 * Math.sin(i * 0.17)), 44 + i * 2)
  const zip = zipSync({ 'set/main.adofai': strToU8(JSON.stringify(raw)), 'set/audio/Loop.wav': h })
  await importFile(page, 'level.zip', Buffer.from(zip))
  await expect(page.locator('#modal-body')).not.toContainText('가이드 비트')
  await page.locator('#report-ok').click()
  await page.locator('[data-mode=practice]').click()
  await page.locator('#start').click()
  await expect(page.locator('#stage-state')).toHaveText('COMPLETE', { timeout: 8500 })
  await expect(page.locator('#tile-count')).toContainText('3 / 3')
  await page.reload()
  await expect(page.locator('#tracklist')).toContainText('ZIP Orbit')
})
test('timing incompatibility blocks play and import errors recover', async ({ page }) => {
  await page.goto('/')
  await importFile(
    page,
    'blocked.adofai',
    chart('조건부', [
      { eventType: 'SetConditionalEvents', floor: 1, perfectTag: 'branch' },
      { eventType: 'SetSpeed', floor: 2, eventTag: 'branch', beatsPerMinute: 200 },
    ]),
  )
  await expect(page.locator('#modal-body')).toContainText('플레이가 차단')
  await page.locator('#report-ok').click()
  await page.locator('#start').click()
  await expect(page.locator('#modal-title')).toHaveText('채보 호환성 보고서')
  await page.locator('#report-ok').click()
  await page.locator('#import-open').click()
  await page
    .locator('#files')
    .setInputFiles({ name: 'bad.adofai', mimeType: 'application/json', buffer: Buffer.from('[]') })
  await expect(page.locator('#modal-title')).toHaveText('가져오기 실패')
  await page.locator('#retry-import').click()
  await expect(page.locator('#file-pick')).toBeVisible()
})
test('visual editor saves, reloads and exports the edited angles', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-page=editor]').click()
  await page.locator('#edit-name').fill('Test Comet')
  await page.locator('[data-angle="90"]').click()
  await page.locator('#save-chart').click()
  await expect(page.locator('#toast')).toContainText('저장')
  const download = page.waitForEvent('download')
  await page.locator('#export-chart').click()
  const d = await download
  expect(d.suggestedFilename()).toBe('Test Comet.adofai')
  const stream = await d.createReadStream()
  const chunks = []
  for await (const chunk of stream!) chunks.push(chunk)
  expect(JSON.parse(Buffer.concat(chunks).toString()).angleData.at(-1)).toBe(90)
  await page.reload()
  await page.locator('[data-page=library]').click()
  await page.locator('.album').filter({ hasText: 'Test Comet' }).click()
  await expect(page.locator('#trackname')).toHaveText('Test Comet')
})
test('touch viewport stays within the screen and supports Canvas fallback', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  })
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type.includes('webgl')) return null
      return Reflect.apply(original, this, [type, ...args])
    } as typeof original
  })
  await page.goto('http://127.0.0.1:4287')
  await expect(page.locator('#start')).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
  await page.locator('[data-mode=practice]').tap()
  await page.locator('#start').tap()
  await expect(page.locator('#stage-state')).toHaveText('ON AIR', { timeout: 10000 })
  await page.locator('#field').tap({ position: { x: 140, y: 135 } })
  await page.locator('#start').tap()
  await expect(page.locator('#stage-state')).toHaveText('PAUSED')
  await page.close()
})
