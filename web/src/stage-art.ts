export const planetColors = { fire: '#ff514e', ice: '#419dff', extra: '#c796ff' }

export function drawField(ctx: CanvasRenderingContext2D, w: number, h: number, detail = true) {
  ctx.fillStyle = '#242431'
  ctx.fillRect(0, 0, w, h)
  const step = detail ? 24 : 40
  ctx.fillStyle = '#39394a'
  for (let y = 12; y < h; y += step) {
    for (let x = 12; x < w; x += step) ctx.fillRect(x, y, 1.4, 1.4)
  }
  ctx.fillStyle = '#444455'
  for (let y = 12; y < h; y += step * 5) {
    for (let x = 12; x < w; x += step * 5) {
      ctx.fillRect(x - 2, y, 5, 1)
      ctx.fillRect(x, y - 2, 1, 5)
    }
  }
}

export function planetArt(kind: keyof typeof planetColors) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  ctx.beginPath()
  ctx.arc(48, 48, 46, 0, Math.PI * 2)
  ctx.fillStyle = planetColors[kind]
  ctx.fill()
  return canvas
}
