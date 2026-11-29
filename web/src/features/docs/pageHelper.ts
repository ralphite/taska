// The helper that runs inside a web-page document (its own sandbox: the page's scripts cannot reach Taska). It tells
// Taska the page's height, the part under the pointer or tapped, and where the parts with comments are; Taska tells it
// whether pointing outlines parts (or a tap picks one), which parts to find, the one picked, and whether a click only
// closes the open comments. A part is the nearest block around what you point at; its key is its place in the page:
// from the nearest element (itself or around it) the page names by an id, a data-part or a data-id no other element
// has (a card the page's own script moves or draws again keeps its comments), else from the page's body.

export const PAGE_HELPER = String.raw`<script>(() => {
  const send = (m) => parent.postMessage(Object.assign({ taskaPage: 1 }, m), '*')
  let mode = false, keys = [], picked = '', shut = false, shutting = false
  const named = (e) => {
    for (const a of ['id', 'data-part', 'data-id']) {
      const v = e.getAttribute(a)
      if (!v || !/^[A-Za-z0-9][\w:.-]{0,79}$/.test(v)) continue
      const s = '[' + a + "='" + v + "']"
      if (document.querySelectorAll(s).length === 1) return s
    }
    return ''
  }
  const place = (el) => {
    const p = []
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const n = named(e)
      if (n) return 'h:' + [n, ...p].join('>')
      let i = 1, s = e
      while ((s = s.previousElementSibling)) i++
      p.unshift(e.tagName.toLowerCase() + ':nth-child(' + i + ')')
    }
    return 'h:body>' + p.join('>')
  }
  const part = (el) => {
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.nodeType !== 1) continue
      const r = el.getBoundingClientRect()
      if (r.width > 40 && r.height > 14 && getComputedStyle(el).display !== 'inline') return el
    }
    return null
  }
  const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })
  // a part that has comments already keeps the key they are under, whichever way it was made
  const keyOf = (el) => {
    for (const k of keys) {
      try { if (document.querySelector(k.slice(2)) === el) return k } catch (_) {}
    }
    return place(el)
  }
  // with the room above it, as a part with comments has it: its buttons go elsewhere when another part's words sit there
  const info = (el) => { const r = el.getBoundingClientRect(); return { key: keyOf(el), text: (el.innerText || '').trim().slice(0, 500), rect: Object.assign(box(r), corner(el, r)) } }
  // r672: the page's height, not its window's: a page as tall as its window (100vh, as apps are) keeps the height it
  // was given, instead of growing with its frame without end; it says so (fill), as it is when it measures
  let tall = ''
  const size = () => {
    const e = document.documentElement
    const h = e.scrollHeight > e.clientHeight + 1 ? e.scrollHeight : Math.ceil(e.getBoundingClientRect().height)
    const fill = Math.abs(h - innerHeight) <= 1 ? 1 : 0
    if (h + ',' + fill !== tall) { tall = h + ',' + fill; send({ h, fill }) }
  }
  // T501: the words at el's top right corner, where its count goes (the strip x .. x + 44): how far below el's top
  // its own words start, and how much room there is above it before the words of another part end (each at most 40)
  const lines = (root, x, from, to) => {
    const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange()
    for (let n, i = 0; (n = w.nextNode()) && i < 400; i++) {
      if (!/\S/.test(n.data)) continue
      range.selectNodeContents(n)
      for (const b of range.getClientRects()) if (b.width > 0 && b.right > x && b.left < x + 44 && b.bottom > from && b.top < to) out.push(b)
    }
    return out
  }
  const corner = (el, r) => {
    const x = Math.max(4, Math.min(r.right - 20, innerWidth - 48))
    const own = lines(el, x, r.top, r.top + 40)
    const near = new Set()
    for (let dy = 2; dy <= 40; dy += 4)
      for (const dx of [6, 22, 38]) {
        const hit = r.top - dy >= 0 && document.elementFromPoint(x + dx, r.top - dy)
        if (hit && !hit.contains(el) && !el.contains(hit)) near.add(hit)
      }
    let up = 40
    for (const e of near) for (const b of lines(e, x, r.top - 40, r.top + 1)) up = Math.min(up, Math.max(0, r.top - b.bottom))
    return { in: Math.round(Math.min(40, ...own.map((b) => Math.max(0, b.top - r.top)))), up: Math.round(up) }
  }
  // r799: where the parts with comments are now; a part hidden or gone has no place (its count is not drawn)
  let said = ''
  const measure = () => {
    const out = {}
    for (const k of keys) {
      try {
        const e = document.querySelector(k.slice(2))
        if (e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') {
          const r = e.getBoundingClientRect()
          // its words now too: a comment whose words are not there any more is not on it (T432 #5145)
          out[k] = Object.assign(box(r), corner(e, r), { text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 4000) })
        }
      } catch (_) {}
    }
    const s = JSON.stringify(out)
    if (s !== said) send({ rects: JSON.parse((said = s)) })
  }
  // where the pointer is in the page, and whether it moved since its last click (r799)
  let at = null, moved = false
  const hoverAt = (x, y, target) => { const el = part(target); send({ hover: el ? info(el) : null, at: [x, y] }) }
  addEventListener('message', (e) => {
    const m = e.data || {}
    if (!m.taska) return
    const was = picked
    mode = m.mode
    keys = m.keys || []
    picked = m.picked || ''
    shut = !!m.shut
    said = '' // Taska asks again: it is told again
    measure()
    // r799: the part let go (a comment just sent) while the pointer moved on to another one: that one is under it now;
    // let go where it was clicked (Esc), nothing lights until the pointer moves
    if (was && !picked && mode === true && at && moved) hoverAt(at[0], at[1], document.elementFromPoint(at[0], at[1]))
  })
  // T497: once a part is picked, no other one lights or can be picked until Esc lets it go
  addEventListener('mousemove', (e) => {
    at = [e.clientX, e.clientY]
    moved = true
    if (mode === true && !picked) hoverAt(e.clientX, e.clientY, e.target)
  })
  document.addEventListener('mouseleave', () => { at = null; if (mode === true) send({ hover: null }) })
  // T502: a drag selects words (and only that); a click where the pointer went down picks the part
  let down = [0, 0]
  addEventListener('mousedown', (e) => { down = [e.clientX, e.clientY]; moved = false }, true)
  addEventListener('click', (e) => {
    if (mode !== true && mode !== 'tap') {
      // Comment mode may be on in Taska before the page has heard: Taska decides (the click itself goes on)
      if (!shutting && Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]) <= 4) { const el = part(e.target); if (el) send({ maybe: info(el) }) }
      return
    }
    // T497: nothing else is picked while one part is; T503: a click that closes open comments only closes them
    if ((mode === true && picked) || shutting) { e.preventDefault(); e.stopPropagation(); return }
    if (Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]) > 4) return
    // r672: on the phone a tap on one of the page's own controls (a button, a link, a field) works it, as in any
    // page; a tap anywhere else picks the part (D50 #7)
    if (mode === 'tap' && e.target.closest && e.target.closest('a[href], button, input, select, textarea, label, summary, [role=button], [role=tab], [role=link], [role=checkbox], [role=switch], [contenteditable], [onclick]')) return
    getSelection().removeAllRanges()
    const el = part(e.target)
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    send({ pick: info(el) })
  }, true)
  // T895: Safari on the iPhone makes a tap a click only on what has a click handler of its own or above it (one on the
  // window does not count): without this a tap on a part's words picked nothing, so no comment could be made
  document.documentElement.addEventListener('click', () => {})
  addEventListener('keydown', (e) => { if (e.key === 'Escape') send({ esc: 1 }) })
  let usedAt = 0 // T449: Taska does not reload under you while you use the page
  let pointer = ''
  const used = (e) => {
    if (e.type === 'pointermove') { if (e.screenX + ',' + e.screenY === pointer) return; pointer = e.screenX + ',' + e.screenY }
    const n = Date.now(); if (n - usedAt > 10000) { usedAt = n; send({ used: 1 }) }
  }
  for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input']) addEventListener(t, used, true)
  // T751 r1251: the pointer moving in the page (at most a few times a second): the page over the window shows its Exit
  let stirAt = 0
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && Date.now() - stirAt > 300) { stirAt = Date.now(); send({ stir: 1 }) } }, true)
  // T503: a click in the page closes open comments, and does nothing else (whatever Taska says meanwhile)
  addEventListener('pointerdown', () => { shutting = shut; send({ down: 1 }) }, true)
  // r799, r672: the page changes itself (its script shows another view, moves a card, adds a line): the counts and
  // outlines follow at the next frame
  let soon = 0
  const again = () => { if (!soon) soon = requestAnimationFrame(() => { soon = 0; size(); measure() }) }
  new ResizeObserver(again).observe(document.documentElement)
  new MutationObserver(again).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  for (const t of ['load', 'transitionend', 'animationend', 'scroll']) addEventListener(t, again, true)
  size()
  send({ ready: 1 }) // Taska answers with what it needs from the page
})()</script>`
