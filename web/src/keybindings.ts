export type KeyMode = 'all' | 'exclude' | 'allow'
export interface KeyBindings {
  keyMode: KeyMode
  keys: string[]
  excludedKeys: string[]
}

export const starterKeys = ['Space', ...'ZXCVASDFJKL'.split('').map(key => 'Key' + key)]

// OS controls, browser navigation and focus navigation remain available.
// Physical codes distinguish both Shift keys, both Enter keys and the number pad.
const reserved = /^(?:Escape|Tab|Meta(?:Left|Right)|OS(?:Left|Right)|AltLeft|PrintScreen|ContextMenu|Unidentified|Power|Sleep|WakeUp|Fn(?:Lock)?|F\d{1,2}|AudioVolume.*|Media.*|Browser.*|Launch.*|Brightness.*)$/
export function playableKey(code: string) {
  return !!code && !reserved.test(code)
}
type KeyStroke = Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey' | 'altKey'>
export function gameplayStroke(event: KeyStroke) {
  if (!playableKey(event.code) || event.metaKey) return false
  if (event.ctrlKey && !['ControlLeft', 'ControlRight', 'AltRight'].includes(event.code)) return false
  return !event.altKey || event.code === 'AltRight'
}
export function acceptsKey(code: string, bindings: KeyBindings) {
  if (!playableKey(code)) return false
  if (bindings.keyMode === 'allow') return bindings.keys.includes(code)
  if (bindings.keyMode === 'exclude') return !bindings.excludedKeys.includes(code)
  return true
}
export function savedBindings(saved?: Partial<KeyBindings>): KeyBindings {
  const keys = saved?.keys?.filter(playableKey) ?? [...starterKeys]
  // Earlier releases stored only an allow-list. Keep deliberate edits to it.
  const customized = keys.length !== starterKeys.length || starterKeys.some(k => !keys.includes(k))
  return {keyMode:saved?.keyMode ?? (customized ? 'allow' : 'all'), keys, excludedKeys:saved?.excludedKeys ?? []}
}
const names: Record<string,string> = {
  Space:'Space', ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→',
  ShiftLeft:'왼쪽 Shift', ShiftRight:'오른쪽 Shift', ControlLeft:'왼쪽 Ctrl', ControlRight:'오른쪽 Ctrl',
  AltRight:'오른쪽 Alt', CapsLock:'Caps Lock', Comma:',', Period:'.', Slash:'/', Semicolon:';',
  Quote:"'", Backquote:'`', Minus:'-', Equal:'=', BracketLeft:'[', BracketRight:']', Backslash:'\\',
}
export function keyLabel(code:string){
  if(names[code])return names[code]
  if(code.startsWith('Numpad'))return '숫자패드 '+code.slice(6)
  return code.replace(/^Key|^Digit/, '')
}