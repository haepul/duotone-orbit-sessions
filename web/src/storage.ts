import {savedBindings, type KeyBindings} from './keybindings'
import type { Level } from './levels'
export interface Preferences extends KeyBindings {
  mode: 'normal' | 'practice'
  difficulty: 'lenient' | 'normal' | 'strict'
  speed: number
  volume: number
  inputOffsetMs: number
  visualOffsetMs: number
  hitSound: boolean
  quality: 'auto' | 'low' | 'high'
}
export const defaults: Preferences = {
  mode: 'normal',
  difficulty: 'normal',
  speed: 1,
  volume: 0.65,
  inputOffsetMs: 0,
  visualOffsetMs: 0,
  ...savedBindings(),
  hitSound: true,
  quality: 'auto',
}
export interface RecordEntry {
  id: string
  levelId: string
  title: string
  accuracy: number
  maxCombo: number
  mode: string
  time: number
  complete: boolean
  progress: number
}
export class SaveManager {
  private database = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('duotone-orbit-studio', 1)
    req.onupgradeneeded = () => {
      for (const name of ['levels', 'preferences', 'records']) req.result.createObjectStore(name)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  async list<T>(name: string): Promise<T[]> {
    const db = await this.database
    return new Promise((res, rej) => {
      const r = db.transaction(name).objectStore(name).getAll()
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
  }
  async put(name: string, id: string, data: unknown) {
    const db = await this.database
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(name, 'readwrite')
      tx.objectStore(name).put(data, id)
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
      tx.onabort = () => rej(tx.error)
    })
  }
  async load() {
    const [levels, prefs, records] = await Promise.all([
      this.list<Level>('levels'),
      this.list<Preferences>('preferences'),
      this.list<RecordEntry>('records'),
    ])
    return { levels, prefs: { ...defaults, ...prefs[0], ...savedBindings(prefs[0]) }, records }
  }
}
