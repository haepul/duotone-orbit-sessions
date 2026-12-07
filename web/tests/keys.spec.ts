import {test,expect} from '@playwright/test'

test('physical keys, distinct modifiers, repeat suppression and saved exclusions work in the play screen',async({page})=>{
  await page.goto('/')
  await page.locator('#settings').click()
  await page.locator('#key-mode').selectOption('exclude')
  await page.locator('#capture').click()
  await page.keyboard.press('ShiftLeft')
  await expect(page.locator('.keychip')).toHaveText('왼쪽 Shift')
  await page.locator('#settings-ok').click()
  await page.reload()
  await page.locator('#settings').click()
  await expect(page.locator('#key-mode')).toHaveValue('exclude')
  await expect(page.locator('.keychip')).toHaveText('왼쪽 Shift')
  await page.locator('#settings-ok').click()

  await page.evaluate(async()=>{
    const {GameEngine}=await import('/src/play.ts')
    const original=GameEngine.prototype.tap
    const tokens:string[]=[]
    ;(window as any).received=tokens
    GameEngine.prototype.tap=function(stamp:number,token:string){
      tokens.push(token)
      return original.call(this,stamp,token)
    }
  })
  await page.locator('[data-mode=practice]').click()
  await page.locator('#start').click()
  await expect(page.locator('#stage-state')).toHaveText(/COUNT IN|ON AIR/)
  const expected=['KeyR','Digit7','Numpad7','ArrowLeft','Semicolon','Enter','Space','CapsLock','ShiftRight','ControlLeft']
  for(const key of [...expected,'ShiftLeft'])await page.keyboard.press(key)
  await page.keyboard.down('KeyG')
  await page.keyboard.down('KeyG')
  await page.keyboard.down('KeyH')
  await page.keyboard.up('KeyH')
  await page.keyboard.up('KeyG')
  await page.keyboard.press('Escape')
  await expect(page.locator('#stage-state')).toHaveText('PAUSED')
  expect(await page.evaluate(()=>(window as any).received)).toEqual([...expected,'KeyG','KeyH'])
})