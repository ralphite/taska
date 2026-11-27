// Mermaid drawings as the page shows them (the drawing itself is app/page/diagrams.ts): Mermaid's message, an SVG
// given ids of its own, so two copies of a diagram never share markers or styles, and one never shrunk past reading.

/** Mermaid's message, its first lines. */
export const mermaidError = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n').slice(0, 4).join('\n')

/** The SVG with its ids (and every reference to them) made unique to `prefix`. */
export function isolateSvg(source: string, prefix: string): string {
  const template = document.createElement('template')
  template.innerHTML = source
  const svg = template.content.querySelector('svg')
  if (!svg) return source
  const ids = new Map<string, string>()
  for (const el of [svg, ...svg.querySelectorAll('[id]')]) {
    const id = el.getAttribute('id')
    if (id) ids.set(id, el === svg ? prefix : `${prefix}-${ids.size}`)
  }
  const urls = (v: string) => v.replace(/url\(\s*(['"]?)#([^\s)'"]+)\1\s*\)/g, (m, q: string, id: string) => (ids.has(id) ? `url(${q}#${ids.get(id)}${q})` : m))
  const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const selectors = ids.size ? new RegExp(`#(${[...ids.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\w-])`, 'g') : null
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) {
      let v = attr.value
      if (attr.name === 'id') v = ids.get(v) || v
      else if (attr.name === 'href' || attr.name === 'xlink:href') v = v.startsWith('#') && ids.has(v.slice(1)) ? `#${ids.get(v.slice(1))}` : v
      else if (attr.name === 'aria-labelledby' || attr.name === 'aria-describedby') v = v.split(/\s+/).map((x) => ids.get(x) || x).join(' ')
      else v = urls(v)
      if (v !== attr.value) el.setAttribute(attr.name, v)
    }
    // selectors' ids apart from declarations, so a colour like #fff stays a colour
    if (el.tagName.toLowerCase() === 'style')
      el.textContent = urls(el.textContent || '').replace(/(^|[{}])([^{}]*)(?=\{)/g, (_, b: string, sel: string) => b + (selectors ? sel.replace(selectors, (_m: string, id: string) => `#${ids.get(id)}`) : sel))
  }
  return template.innerHTML
}

/** How small a diagram may be shrunk to fit: its 16px words stay 12px (T893: on the phone, 50 of 63 diagrams in
 * system-design were shrunk to words of 2 to 9px). A wider one scrolls sideways instead. */
export const MIN_SCALE = 0.75

/** The SVG with a smallest size of its drawing at MIN_SCALE, so it fits its place only down to readable words. */
export function readableSvg(source: string): string {
  const template = document.createElement('template')
  template.innerHTML = source
  const svg = template.content.querySelector('svg')
  const box = svg?.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!svg || !box || box.length !== 4 || !(box[2] > 0 && box[3] > 0)) return source
  svg.style.minWidth = `${Math.round(box[2] * MIN_SCALE)}px`
  svg.style.minHeight = `${Math.round(box[3] * MIN_SCALE)}px`
  return template.innerHTML
}
