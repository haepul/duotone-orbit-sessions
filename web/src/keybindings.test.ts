import {it,expect} from 'vitest'
import {acceptsKey,gameplayStroke,savedBindings,starterKeys} from './keybindings'

it('upgrades previously saved default bindings and keeps a custom allow-list',()=>{
  expect(savedBindings({keys:[...starterKeys]}).keyMode).toBe('all')
  const custom=savedBindings({keys:['Space','Numpad1']})
  expect(custom.keyMode).toBe('allow')
  expect(acceptsKey('Numpad1',custom)).toBe(true)
  expect(acceptsKey('Digit1',custom)).toBe(false)
})
it('keeps browser commands out of play and distinguishes physical key exclusions',()=>{
  const cfg=savedBindings({keyMode:'exclude',excludedKeys:['ShiftLeft']})
  expect(acceptsKey('ShiftRight',cfg)).toBe(true)
  expect(acceptsKey('ShiftLeft',cfg)).toBe(false)
  for(const code of ['Escape','F5','Tab','MetaLeft'])expect(acceptsKey(code,cfg)).toBe(false)
  expect(gameplayStroke({code:'KeyR',altKey:false,metaKey:false,ctrlKey:true})).toBe(false)
  expect(gameplayStroke({code:'ControlLeft',altKey:false,metaKey:false,ctrlKey:true})).toBe(true)
})
