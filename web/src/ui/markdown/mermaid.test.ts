// T893 (Yadong r1512): on the phone, diagrams were shrunk to fit until their words were 2 to 9px. A diagram is shrunk
// only down to readable words; wider than its place, it scrolls.

import { describe, expect, test } from 'vitest'
import { MIN_SCALE, readableSvg } from './mermaid'

const svg = (attrs: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 1200px;" ${attrs}><g></g></svg>`
const style = (out: string) => new DOMParser().parseFromString(out, 'text/html').querySelector('svg')!.getAttribute('style')

describe('a diagram is shrunk only down to readable words (T893)', () => {
  test('its smallest size is its drawing at MIN_SCALE, its own sizing kept', () => {
    const s = style(readableSvg(svg('viewBox="-50 -10 1200 400"')))
    expect(MIN_SCALE).toBe(0.75)
    expect(s).toContain('max-width: 1200px')
    expect(s).toContain('min-width: 900px')
    expect(s).toContain('min-height: 300px')
  })
  test('without a drawing size it is left as it is', () => {
    for (const a of ['', 'viewBox="0 0 0 0"', 'viewBox="nonsense"']) expect(readableSvg(svg(a))).toBe(svg(a))
  })
})
