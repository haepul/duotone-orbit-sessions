import type { Ornament, PostFrame } from './visuals'
import type { BackgroundStyle } from './chart'
import { ImageCache } from './image-cache'

interface Point {
  x: number
  y: number
}
interface Camera {
  project(pt: Point): Point
  unit: number
  angle: number
  pos: Point
}
const newCanvas = () => document.createElement('canvas')
const norm = (key: string) =>
  key
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
    .toLowerCase()
export class Compositor {
  private surface?: HTMLCanvasElement
  private readonly scene = newCanvas()
  private readonly lit = newCanvas()
  private readonly previous = newCanvas()
  private previousTime = -Infinity
  private readonly images: ImageCache
  private readonly tints = new Map<string, HTMLCanvasElement>()
  private bgKey = ''
  constructor(
    private readonly host: HTMLElement,
    private readonly refresh: () => void,
  ) {
    this.images = new ImageCache(() => {
      this.bgKey = ''
      refresh()
    })
  }
  setAssets(assets?: Record<string, Blob>) {
    this.images.set(assets)
    this.tints.clear()
    this.bgKey = ''
    this.previousTime = -Infinity
    this.refresh()
  }
  reset() {
    this.previousTime = -Infinity
    this.bgKey = ''
  }
  background(
    canvas: HTMLCanvasElement,
    base: string,
    style: BackgroundStyle | undefined,
    camera: Camera,
    w: number,
    h: number,
  ) {
    if (!style?.image) {
      this.bgKey = ''
      return false
    }
    const dx = -(1 - style.parallaxX) * camera.pos.x * camera.unit,
      dy = -(1 - style.parallaxY) * camera.pos.y * camera.unit
    const angle = style.lockRotation ? 0 : camera.angle
    const key = [
      base,
      style.image,
      style.tint,
      style.mode,
      style.scale,
      style.loop,
      style.smooth,
      angle,
      dx.toFixed(2),
      dy.toFixed(2),
      w,
      h,
    ].join('|')
    if (this.bgKey === key) return true
    this.bgKey = key
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = base || '#000'
    ctx.fillRect(0, 0, w, h)
    const asset = this.images.get(style.image)
    if (!asset) return true
    const image = this.tinted(style.image, style.tint)
    if (!image) return true
    const native = style.mode === 'Unscaled' || style.mode === 'Tiled'
    const width = (native ? asset.width : w) * style.scale,
      height = (native ? asset.height : h) * style.scale
    ctx.save()
    ctx.imageSmoothingEnabled = style.smooth
    ctx.translate(w / 2, h / 2)
    ctx.rotate(angle)
    ctx.translate(dx, dy)
    if (style.tint.length === 9) ctx.globalAlpha = parseInt(style.tint.slice(7), 16) / 255
    if (style.loop || style.mode === 'Tiled' || style.mode === 'TiledToScreen') {
      const pattern = ctx.createPattern(image, 'repeat')
      if (pattern) {
        pattern.setTransform(
          new DOMMatrix()
            .translate(-width / 2, -height / 2)
            .scale(width / image.width, height / image.height),
        )
        ctx.fillStyle = pattern
        const diagonal = Math.hypot(w, h)
        ctx.fillRect(-diagonal - dx, -diagonal - dy, diagonal * 2, diagonal * 2)
      }
    } else ctx.drawImage(image, -width / 2, -height / 2, width, height)
    ctx.restore()
    return true
  }
  private tinted(name: string, tint: string) {
    const image = this.images.get(name)?.picture
    if (!image || tint.slice(0, 7).toLowerCase() === '#ffffff') return image
    const key = norm(name) + tint
    let surface = this.tints.get(key)
    if (!surface) {
      surface = newCanvas()
      const reduction = Math.min(1, 1024 / Math.max(image.width, image.height))
      surface.width = Math.max(1, Math.round(image.width * reduction))
      surface.height = Math.max(1, Math.round(image.height * reduction))
      const ctx = surface.getContext('2d')!
      ctx.drawImage(image, 0, 0, surface.width, surface.height)
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = tint.slice(0, 7)
      ctx.fillRect(0, 0, surface.width, surface.height)
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(image, 0, 0, surface.width, surface.height)
      if (this.tints.size >= 4) this.tints.delete(this.tints.keys().next().value!)
      this.tints.set(key, surface)
    }
    return surface
  }
  private ornament(ctx: CanvasRenderingContext2D, d: Ornament, camera: Camera, w: number, h: number) {
    const pt = d.camera
      ? { x: w * 0.5 + d.x * camera.unit, y: h * 0.5 + d.y * camera.unit }
      : camera.project(d)
    if (Math.abs(d.sx) < 0.0001 || Math.abs(d.sy) < 0.0001) return
    const margin = camera.unit * 16 * Math.max(1, Math.abs(d.sx), Math.abs(d.sy))
    if (pt.x < -margin || pt.y < -margin || pt.x > w + margin || pt.y > h + margin) return
    ctx.save()
    ctx.translate(pt.x, pt.y)
    ctx.rotate((-d.rotation * Math.PI) / 180)
    ctx.scale(d.sx, d.sy)
    ctx.globalAlpha = d.opacity
    if (d.image) {
      const base = this.images.get(d.image),
        image = this.tinted(d.image, d.color)
      if (base && image) {
        // ADOFAI decoration sprites use their native pixel dimensions.
        const width = (base.width * camera.unit) / 100,
          height = (base.height * camera.unit) / 100
        ctx.imageSmoothingEnabled = d.smooth
        ctx.drawImage(image, -width / 2, -height / 2, width, height)
      }
    } else if (d.text) {
      ctx.fillStyle = d.color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const size = Math.max(3, camera.unit * 0.55)
      ctx.font = '600 ' + size + 'px system-ui, sans-serif'
      const lines = d.text.split('\n')
      for (let i = 0; i < lines.length; i++)
        ctx.fillText(lines[i], 0, (i - (lines.length - 1) / 2) * size * 1.15)
    }
    ctx.restore()
  }
  draw(
    bg: HTMLCanvasElement,
    world: HTMLCanvasElement,
    post: PostFrame | undefined,
    camera: Camera,
    time: number,
    w: number,
    h: number,
    flash: string,
    flashAlpha: number,
    flashBehind: boolean,
    light = false,
  ) {
    if (
      !post ||
      !(
        (!light && post.filter !== 'none') ||
        post.tileX !== 1 ||
        post.tileY !== 1 ||
        post.scrollX ||
        post.scrollY ||
        (!light && post.bloom) ||
        (!light && post.mirrors) ||
        post.ornaments.length ||
        flashAlpha
      )
    ) {
      if (this.surface) this.surface.style.display = 'none'
      this.previousTime = -Infinity
      return
    }
    if (!this.surface) {
      this.surface = newCanvas()
      this.surface.setAttribute('aria-hidden', 'true')
      this.surface.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
      this.host.append(this.surface)
    }
    this.surface.style.display = 'block'
    const sw = Math.max(1, Math.round(w)),
      sh = Math.max(1, Math.round(h))
    for (const canvas of [this.surface, this.scene, this.previous])
      if (canvas.width !== sw || canvas.height !== sh) {
        canvas.width = sw
        canvas.height = sh
        this.previousTime = -Infinity
      }
    const ctx = this.scene.getContext('2d')!
    ctx.drawImage(bg, 0, 0, w, h)
    const flashFrame = () => {
      ctx.save()
      ctx.globalAlpha = flashAlpha
      ctx.fillStyle = flash
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }
    if (flashBehind && flashAlpha > 0) flashFrame()
    for (const d of post.ornaments) if (d.depth > 0) this.ornament(ctx, d, camera, w, h)
    ctx.drawImage(world, 0, 0, w, h)
    for (const d of post.ornaments) if (d.depth <= 0) this.ornament(ctx, d, camera, w, h)
    if (!light && post.bloom > 0.001) {
      const lw = Math.max(1, Math.min(150, Math.round(w * 0.22)))
      const lh = Math.max(1, Math.round((lw * h) / w))
      if(this.lit.width!==lw || this.lit.height!==lh){this.lit.width=lw;this.lit.height=lh}
      const small = this.lit.getContext('2d', { willReadFrequently: true })!
      small.drawImage(this.scene, 0, 0, this.lit.width, this.lit.height)
      const pixels = small.getImageData(0, 0, this.lit.width, this.lit.height),
        rgb = pixels.data
      const tint = parseInt(post.bloomColor.slice(1, 7), 16)
      for (let i = 0; i < rgb.length; i += 4) {
        const luminance = (rgb[i] * 0.2126 + rgb[i + 1] * 0.7152 + rgb[i + 2] * 0.0722) / 255
        rgb[i + 3] = 255 * Math.max(0, (luminance - post.threshold) / Math.max(0.01, 1 - post.threshold))
        rgb[i] *= ((tint >>> 16) & 255) / 255
        rgb[i + 1] *= ((tint >>> 8) & 255) / 255
        rgb[i + 2] *= (tint & 255) / 255
      }
      small.putImageData(pixels, 0, 0)
      ctx.save()
      ctx.filter = 'blur(5px)'
      ctx.globalAlpha = Math.min(1, post.bloom)
      ctx.globalCompositeOperation = 'lighter'
      ctx.drawImage(this.lit, 0, 0, w, h)
      ctx.restore()
    }
    if (!flashBehind && flashAlpha > 0) flashFrame()
    const out = this.surface.getContext('2d')!
    out.clearRect(0, 0, w, h)
    out.filter = light ? 'none' : post.filter
    const tw = w / post.tileX,
      th = h / post.tileY
    const wrap = (v: number, size: number) => ((v % size) + size) % size
    const ox = wrap(post.scrollX * w + (w - tw) / 2, tw),
      oy = wrap(post.scrollY * h + (h - th) / 2, th)
    for (let y = oy - th; y < h - 0.001; y += th)
      for (let x = ox - tw; x < w - 0.001; x += tw) {
        if (x + tw <= 0.001 || y + th <= 0.001) continue
        out.drawImage(this.scene, x, y, tw + 0.01, th + 0.01)
      }
    out.filter = 'none'
    if (!light && post.mirrors) {
      if (time >= this.previousTime && time - this.previousTime < 0.25) {
        out.globalAlpha = 0.44
        out.drawImage(this.previous, w * 0.023, h * 0.023, w * 0.954, h * 0.954)
        out.globalAlpha = 1
      }
      this.previous.getContext('2d')!.drawImage(this.surface, 0, 0)
      this.previousTime = time
    } else this.previousTime = -Infinity
  }
  close() {
    this.images.set()
    this.tints.clear()
    this.surface?.remove()
  }
}
