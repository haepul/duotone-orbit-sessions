import {test,expect} from '@playwright/test'
import {zipSync,strToU8} from 'fflate'

test('nested ZIP cover, background and extensionless decoration are available during local play',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto('/')
  const pixel=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const ctx=c.getContext('2d')!;ctx.fillStyle='#fa1766';ctx.fillRect(0,0,32,32);return c.toDataURL().split(',')[1]})
  const png=Buffer.from(pixel,'base64')
  const map={angleData:[0,0,90,0,0,0],settings:{song:'Neon fixture',bpm:120,countdownTicks:2,bgImage:'../art/Album%20Night.png',previewImage:'../art/Cover.png'},actions:[],decorations:[{floor:0,eventType:'AddDecoration',decorationImage:'../art/Moon',tag:'moon'}]}
  const data=zipSync({'pack/maps/level.adofai':strToU8(JSON.stringify(map)),'pack/art/Album Night.png':png,'pack/art/Cover.png':png,'pack/art/Moon.png':png})
  await page.locator('#import-open').click()
  await page.locator('#files').setInputFiles({name:'neon.zip',mimeType:'application/zip',buffer:Buffer.from(data)})
  await expect(page.locator('#modal-title')).toHaveText('채보 호환성 보고서')
  await expect(page.locator('.report-meta')).toContainText('이미지 3개')
  await expect(page.locator('#modal-body')).not.toContainText('에셋을 찾지 못')
  await expect.poll(()=>page.locator('#canvas-host canvas').first().evaluate(el=>Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(4,4,1,1).data).slice(0,3).join(','))).toBe('250,23,102')
  await expect(page.locator('#tracklist img').last()).toBeVisible()
  await page.locator('#report-play').click()
  await expect(page.locator('#stage-state')).toHaveText(/COUNT IN|ON AIR/)
  expect(errors).toEqual([])
})
