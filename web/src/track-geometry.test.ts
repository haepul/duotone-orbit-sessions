import { describe, expect, it } from 'vitest'
import { CameraSystem, followTrack, previewFloor, tileOutline } from './track-geometry'

describe('top-down track geometry', () => {
  it('renders a straight beat as a rectangle with a shared edge', () => {
    const route = [0, 1, 2, 3].map(x => ({x, y: 0}))
    const a = tileOutline(route[1], route[0], route[2])
    const b = tileOutline(route[2], route[1], route[3])
    expect(a).toHaveLength(4)
    expect(a[1]).toEqual(b[0])
    expect(a[2]).toEqual(b[3])
    expect(a[0].y).toEqual(a[1].y)
    expect(a[1].x).toEqual(a[2].x)
  })
  it('keeps the edge shared through a turn and caps a reversing tile', () => {
    const route = [{x:0,y:0},{x:1,y:0},{x:1,y:-1},{x:1,y:-2}]
    const corner = tileOutline(route[1],route[0],route[2])
    const next = tileOutline(route[2],route[1],route[3])
    expect(corner[2]).toEqual(next[0])
    expect(corner[3]).toEqual(next[3])
    expect(tileOutline(route[1],route[0],route[0])).toHaveLength(4)
  })
  it('preserves the radius in every direction even with a rotated offset camera', () => {
    const camera = new CameraSystem({x:5,y:-2},{x:400,y:220},52,0.39)
    const c = camera.project({x:8,y:2})
    for(let i=0;i<24;i++){
      const theta=i*Math.PI/12
      const q=camera.project({x:8+Math.cos(theta),y:2+Math.sin(theta)})
      expect(Math.hypot(q.x-c.x,q.y-c.y)).toBeCloseTo(52,8)
    }
  })
  it('frames the first bend after the opening straight', () => {
    expect(previewFloor([{x:0,y:0},{x:1,y:0},{x:2,y:0},{x:3,y:0},{x:3,y:-1}])).toBe(2)
  })
  it('continues through a straight beat and meets the same corner on an early or late landing', () => {
    const tiles = [[0,0], [1,0], [2,0], [2,-1], [2,-2]].map(([x,y], i) => ({x,y,time:i,wait:0}))
    expect(followTrack(tiles, 1, 1.25)).toEqual({x:.75,y:0})
    expect(followTrack(tiles, 1, 1.75)).toEqual({x:1.25,y:0})
    expect(followTrack(tiles, 2, 1.96)).toEqual(followTrack(tiles, 1, 1.96))
    expect(followTrack(tiles, 1, 2.04)).toEqual(followTrack(tiles, 2, 2.04))
    expect(followTrack(tiles, 2, 2.5)).toEqual({x:1.875,y:-.125})
    tiles[3].wait = .5
    expect(followTrack(tiles, 2, 2.4)).toEqual({x:2,y:0})
    expect(followTrack(tiles, 4, 4)).toEqual(tiles[4])
  })
})
