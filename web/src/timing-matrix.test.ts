import { describe, it, expect } from 'vitest'
import cases from '../tests/timing-fixtures.json'
import { parseChart, compileChart } from './chart'
// Reference values use SharpFAI 1.1.6 GetNoteTimesNew, converted from the
// four-beat count-in to source-audio time. All fixture charts are original.
describe('SharpFAI reference clock', () => {
  for (const row of cases)
    it(row.name, () => {
      const targets = compileChart(parseChart(JSON.stringify(row.chart))).tiles.slice(1)
      expect(targets.length).toBe(row.expectedMs.length)
      for (const [i, t] of targets.entries())
        expect(Math.abs(t.time * 1000 - row.expectedMs[i])).toBeLessThan(0.0001)
    })
})
