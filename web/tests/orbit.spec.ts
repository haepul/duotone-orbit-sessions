import { test, expect } from '@playwright/test'

test('both trails remain visible at a pivot swap and judgments stay on their landing tiles', async ({page}) => {
  await page.route('**/orbit-fixture', r => r.fulfill({contentType:'text/html',
    body:'<main style="position:relative;width:720px;height:500px"></main>'}))
  await page.goto('/orbit-fixture')
  const result = await page.evaluate(async () => {
    const { StageRenderer } = await import('/src/render.ts')
    const { compileChart, samplePlanets } = await import('/src/chart.ts')
    const { followTrack } = await import('/src/track-geometry.ts')
    const host = document.querySelector('main')!
    const stage = new StageRenderer(host)
    const chart = compileChart({angleData:[0,0,0,90,90],settings:{bpm:120},actions:[],decorations:[]})
    stage.setQuality('high')
    stage.setChart(chart)
    // Run synchronously on the initially visible Canvas renderer.
    const show = (i:number, t:number) => stage.setView({state:'playing',visualTime:t,currentIndex:i,judgments:i,judgment:'Perfect'})
    for (let frame = 24; frame <= 70; frame++)
      show(frame < 60 ? 1 : 2, frame / 120)
    const now = 70 / 120
    const context = host.querySelectorAll('canvas')[1].getContext('2d')!
    const sample = (when:number, tile:number, color:string) => {
      const camera = followTrack(chart.tiles, 2, now)
      const planet = samplePlanets(chart,tile,when).find((p:{color:string}) => p.color === color)!
      return Array.from(context.getImageData(Math.round(360+(planet.x-camera.x)*50),Math.round(250+(planet.y-camera.y)*50),1,1).data)
    }
    const previous = sample(.41,1,'fire'), current = sample(.509,2,'ice')
    const label = host.querySelector<HTMLElement>('.landing-label')!
    const atHit = parseFloat(label.style.left)
    show(2,.83)
    const afterPan = parseFloat(label.style.left)
    show(3,1.07)
    const expired = !label.isConnected
    stage.setChart(chart)
    const cleared = !host.querySelector('.landing-label')
    stage.destroy()
    return {previous,current,atHit,afterPan,expired,cleared}
  })
  expect(result.previous[0] - result.previous[2]).toBeGreaterThan(25)
  expect(result.current[2] - result.current[0]).toBeGreaterThan(50)
  expect(result.afterPan).toBeLessThan(result.atHit)
  expect(result.expired && result.cleared).toBe(true)
})

test('a sparse frame on a fast turn draws the intervening arc', async ({page}) => {
  await page.route('**/sparse-orbit', route => route.fulfill({contentType:'text/html',
    body:'<main style="position:relative;width:720px;height:500px"></main>'}))
  await page.goto('/sparse-orbit')
  const pixel = await page.evaluate(async () => {
    const {StageRenderer} = await import('/src/render.ts')
    const {compileChart, samplePlanets} = await import('/src/chart.ts')
    const {followTrack} = await import('/src/track-geometry.ts')
    const host = document.querySelector('main')!
    const stage = new StageRenderer(host)
    const chart = compileChart({angleData:[0,0,0,90],settings:{bpm:600},actions:[],decorations:[]})
    stage.setChart(chart)
    for (const t of [.004, .074]) stage.setView({state:'playing',currentIndex:1,visualTime:t})
    const camera = followTrack(chart.tiles, 1, .074)
    const planet = samplePlanets(chart, 1, .039).find(p => !p.fixed)!
    const ctx = host.querySelectorAll('canvas')[1].getContext('2d')!
    const [r,g,b,a] = ctx.getImageData(Math.round(360+(planet.x-camera.x)*50),
      Math.round(250+(planet.y-camera.y)*50),1,1).data
    stage.destroy()
    return {contrast:planet.color==='fire'?r-b:b-r, alpha:a}
  })
  expect(pixel.contrast).toBeGreaterThan(65)
  expect(pixel.alpha).toBeGreaterThan(120)
})
