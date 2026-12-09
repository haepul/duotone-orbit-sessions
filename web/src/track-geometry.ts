export interface Point { x: number; y: number }
const point = (x: number, y: number): Point => ({ x, y })
const mid = (a: Point, b: Point) => point((a.x + b.x) / 2, (a.y + b.y) / 2)
const shift = (a: Point, direction: Point, distance: number) =>
  point(a.x + direction.x * distance, a.y + direction.y * distance)
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const direction = (a: Point, b: Point) => {
  const len = length(a, b)
  return len > 0.000001 ? point((b.x - a.x) / len, (b.y - a.y) / len) : point(1, 0)
}
const perp = (dir: Point) => point(-dir.y, dir.x)

/** Join two half-rectangles at the tile center. Adjacent tiles share an entire edge. */
export function tileOutline(tile: Point, before?: Point, after?: Point): Point[] {
  const previous = before ?? (after ? point(2 * tile.x - after.x, 2 * tile.y - after.y) : point(tile.x - 1, tile.y))
  const next = after ?? point(2 * tile.x - previous.x, 2 * tile.y - previous.y)
  const incoming = direction(previous, tile), outgoing = direction(tile, next)
  const a = mid(previous, tile), b = mid(tile, next)
  const n = perp(incoming), m = perp(outgoing), halfWidth = 0.265
  const dot = incoming.x * outgoing.x + incoming.y * outgoing.y
  if (dot < -0.999) {
    const tip = shift(tile, incoming, halfWidth)
    return [shift(a, n, -halfWidth), shift(tip, n, -halfWidth), shift(tip, n, halfWidth), shift(a, n, halfWidth)]
  }
  if (dot > 0.9999) return [shift(a, n, -halfWidth), shift(b, m, -halfWidth), shift(b, m, halfWidth), shift(a, n, halfWidth)]
  const bisector = direction(point(0, 0), point(n.x + m.x, n.y + m.y))
  const reach = Math.min(halfWidth * 1.75, halfWidth / Math.max(.01, n.x * bisector.x + n.y * bisector.y))
  return [shift(a, n, -halfWidth), shift(tile, bisector, -reach), shift(b, m, -halfWidth),
    shift(b, m, halfWidth), shift(tile, bisector, reach), shift(a, n, halfWidth)]
}

type CameraFloor = Point & { time: number; wait: number }

// Adjacent arcs share the same camera position at the beat, including at a corner.
export function followTrack(tiles: CameraFloor[], landed: number, time: number): Point {
  let i = landed
  if (i > 0 && time < tiles[i].time) i--
  else if (i + 1 < tiles.length && time >= tiles[i + 1].time) i++
  const here = tiles[i], next = tiles[i + 1]
  if (!next) return here
  const start = i && !next.wait ? mid(tiles[i - 1], here) : here
  const end = tiles[i + 2] && !tiles[i + 2].wait ? mid(here, next) : next
  const depart = here.time + next.wait
  const t = Math.max(0, Math.min(1, (time - depart) / Math.max(.001, next.time - depart)))
  const a = (1 - t) ** 2, b = 2 * (1 - t) * t, c = t * t
  return point(start.x * a + here.x * b + end.x * c, start.y * a + here.y * b + end.y * c)
}

/** x/y always share a single scale. A change in camera angle preserves distances and timing angles. */
export class CameraSystem {
  private readonly cos: number
  private readonly sin: number
  constructor(readonly pos: Point, readonly origin: Point, readonly unit: number, readonly angle: number) {
    this.cos = Math.cos(angle)
    this.sin = Math.sin(angle)
  }
  project(a: Point) {
    const x = a.x - this.pos.x, y = a.y - this.pos.y
    return point(this.origin.x + (x * this.cos - y * this.sin) * this.unit,
      this.origin.y + (x * this.sin + y * this.cos) * this.unit)
  }
}

export function previewFloor(tiles: Point[]) {
  for (let i = 1; i < Math.min(tiles.length - 1, 256); i++) {
    const a = direction(tiles[i - 1], tiles[i]), b = direction(tiles[i], tiles[i + 1])
    if (a.x * b.x + a.y * b.y < .98) return Math.max(0, i - 1)
  }
  return Math.max(0, Math.min(4, tiles.length - 2))
}

export function drawFlatTile(
  ctx: CanvasRenderingContext2D,
  route: Point[],
  index: number,
  project: (vertex: Point) => Point,
  color: string,
  border: string,
  strokeWidth: number,
) {
  const shape = tileOutline(route[index], route[index - 1], route[index + 1])
  ctx.beginPath()
  shape.forEach((vertex, i) => {
    const screen = project(vertex)
    if (i) ctx.lineTo(screen.x, screen.y)
    else ctx.moveTo(screen.x, screen.y)
  })
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = strokeWidth
  ctx.strokeStyle = border
  ctx.lineJoin = 'miter'
  ctx.stroke()
}
