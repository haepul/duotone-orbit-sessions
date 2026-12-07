const norm = (name: string) =>
  name
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
    .toLowerCase()
type Decoded = { picture: ImageBitmap | HTMLImageElement; width: number; height: number; bytes: number }
function release(asset: Decoded) {
  if ('close' in asset.picture) asset.picture.close()
  else asset.picture.src = ''
}

// Read a small header before decoding so multi-megapixel JPEG/PNG backgrounds can
// be reduced during decode, rather than keeping their original RGBA buffers alive.
async function dimensions(blob: Blob): Promise<[number, number] | undefined> {
  const bytes = new DataView(await blob.slice(0, 65536).arrayBuffer())
  if (bytes.byteLength < 26) return
  if (bytes.getUint32(0) === 0x89504e47) return [bytes.getUint32(16), bytes.getUint32(20)]
  if (bytes.getUint16(0) === 0x4749) return [bytes.getUint16(6, true), bytes.getUint16(8, true)]
  if (bytes.getUint16(0) !== 0xffd8) return
  let i = 2
  while (i + 10 < bytes.byteLength) {
    if (bytes.getUint8(i) !== 255) break
    const type = bytes.getUint8(i + 1)
    if (type === 192 || type === 193 || type === 194)
      return [bytes.getUint16(i + 7), bytes.getUint16(i + 5)]
    const length = bytes.getUint16(i + 2)
    if (length < 2) break
    i += 2 + length
  }
}
export class ImageCache {
  private files = new Map<string, Blob>()
  private live = new Map<string, Decoded>()
  private queue = new Map<string, Blob>()
  private active = new Set<string>()
  private bad = new Set<string>()
  private generation = 0
  private decoding = 0
  private bytes = 0
  constructor(private readonly redraw: () => void) {}
  set(files?: Record<string, Blob>) {
    this.generation++
    this.queue.clear()
    this.bad.clear()
    this.active.clear()
    for (const a of this.live.values()) release(a)
    this.live.clear()
    this.files.clear()
    this.bytes = 0
    for (const [name, blob] of Object.entries(files ?? {})) this.files.set(norm(name), blob)
  }
  get(name: string): Decoded | undefined {
    const key = norm(name),
      item = this.live.get(key)
    if (item) {
      this.live.delete(key)
      this.live.set(key, item)
      return item
    }
    const blob = this.files.get(key)
    if (blob && !this.bad.has(key) && !this.active.has(key) && !this.queue.has(key)) {
      this.queue.set(key, blob)
      this.pump()
    }
  }
  private pump() {
    while (this.decoding < 2 && this.queue.size) {
      const [key, blob] = this.queue.entries().next().value!
      this.queue.delete(key)
      this.active.add(key)
      const generation = this.generation
      this.decoding++
      void this.decode(blob)
        .then((asset) => {
          if (generation !== this.generation) {
            release(asset)
            return
          }
          while (this.live.size && this.bytes + asset.bytes > 32 * 1024 * 1024) {
            const [oldKey, old] = this.live.entries().next().value!
            release(old)
            this.bytes -= old.bytes
            this.live.delete(oldKey)
          }
          this.live.set(key, asset)
          this.bytes += asset.bytes
          this.redraw()
        })
        .catch(() => {
          if (generation === this.generation) this.bad.add(key)
        })
        .finally(() => {
          this.decoding--
          if (generation === this.generation) this.active.delete(key)
          this.pump()
        })
    }
  }
  private async decode(blob: Blob): Promise<Decoded> {
    const dims = await dimensions(blob)
    const scale = dims ? Math.min(1, 1600 / Math.max(...dims)) : 1
    let picture: ImageBitmap | HTMLImageElement
    try {
      picture = await createImageBitmap(
        blob,
        dims && scale < 1
          ? {
              resizeWidth: Math.max(1, Math.round(dims[0] * scale)),
              resizeHeight: Math.max(1, Math.round(dims[1] * scale)),
              resizeQuality: 'high',
            }
          : {},
      )
    } catch {
      const el = new Image(),
        url = URL.createObjectURL(blob)
      try {
        el.src = url
        await el.decode()
        picture = el
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    const [width, height] = dims ?? [picture.width, picture.height]
    if (Math.max(picture.width, picture.height) > 1600 && typeof createImageBitmap === 'function') {
      const reduce = 1600 / Math.max(picture.width, picture.height)
      const small = await createImageBitmap(picture, {
        resizeWidth: Math.max(1, Math.round(picture.width * reduce)),
        resizeHeight: Math.max(1, Math.round(picture.height * reduce)),
      })
      if ('close' in picture) picture.close()
      else picture.src = ''
      picture = small
    }
    return { picture, width, height, bytes: picture.width * picture.height * 4 }
  }
}
