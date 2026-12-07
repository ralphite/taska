// A phone sheet pulled down by what it shows (T931; every sheet, r1556): when everything a finger is on is scrolled to its
// top, pulling down moves the sheet with the finger instead of bouncing the page, and letting go far enough (or with a
// quick flick) it slides on out and closes (Sheet, slideAway); short of that it slides back. Its handle and title row drag it the way every sheet does
// (Sheet); a part that keeps the touch for itself (the circle drawn round a part, marked touch-none), a sideways
// drag, a text selection, a field being typed in and a second finger leave the touch to the page.

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/** how far a pull goes before letting go closes the sheet (as its handle) */
export const PULL_CLOSE_PX = 80
/** a flick: this fast (px per ms) and at least this far closes it too */
const FLICK = { speed: 0.6, px: 24 }

/** how long a sheet let go of slides on out of the screen before it closes (r1558) */
export const SLIDE_MS = 200

/** A sheet let go of far enough: it slides on down out of the screen from where the finger left it while the dim
 * behind it fades, then closes (r1558); with reduced motion it closes at once. Its look is put back after, for a
 * sheet that stays (another one drawn in it). */
export function slideAway(box: HTMLElement, dim: HTMLElement | null, close: () => void) {
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const reset = () => {
    box.style.transition = box.style.transform = ''
    if (dim) dim.style.transition = dim.style.backgroundColor = ''
  }
  if (reduced) {
    reset()
    return close()
  }
  box.style.transition = `transform ${SLIDE_MS}ms ease-in`
  box.style.transform = 'translateY(100%)'
  if (dim) {
    dim.style.transition = `background-color ${SLIDE_MS}ms ease-in`
    dim.style.backgroundColor = 'transparent'
  }
  setTimeout(() => {
    close()
    requestAnimationFrame(reset)
  }, SLIDE_MS)
}

/** whether every scrolling box from `t` up to `root` is at its top */
export function atTop(t: Element | null, root: Element): boolean {
  for (let el = t; el && el !== root.parentElement; el = el.parentElement) {
    if (el instanceof HTMLElement && el.scrollTop > 0) return false
  }
  return true
}

export function usePullClose(ref: RefObject<HTMLElement | null>, on: boolean, onClose: () => void) {
  // the latest close, so a sheet drawn anew mid-pull keeps the pull going
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const box = ref.current
    if (!box || !on) return
    let g: { y0: number; x0: number; t0: number; dy: number; pull: boolean; off: boolean; target: Element } | null = null
    const moveTo = (dy: number) => {
      box.style.transition = 'none'
      box.style.transform = dy ? `translateY(${dy}px)` : ''
    }
    const start = (e: TouchEvent) => {
      const t = e.target as Element
      g = null
      if (e.touches.length !== 1 || t.closest('[data-handle], header, .touch-none, input, textarea, [contenteditable="true"]')) return
      const sel = typeof getSelection === 'function' ? getSelection() : null
      if (sel && !sel.isCollapsed) return
      const p = e.touches[0]
      g = { y0: p.clientY, x0: p.clientX, t0: e.timeStamp, dy: 0, pull: false, off: false, target: t }
    }
    const move = (e: TouchEvent) => {
      if (!g || g.off) return
      if (e.touches.length !== 1) return void (g.off = true)
      const p = e.touches[0]
      const dy = p.clientY - g.y0
      const dx = p.clientX - g.x0
      if (!g.pull) {
        // the first move decides: down and more down than sideways, with nothing above to scroll back to, pulls
        if (dy <= 0 || Math.abs(dx) > dy || !atTop(g.target, box)) return void (g.off = true)
        g.pull = true
        g.y0 = p.clientY
        g.t0 = e.timeStamp
      }
      if (e.cancelable) e.preventDefault()
      g.dy = Math.max(0, p.clientY - g.y0)
      moveTo(g.dy)
    }
    const end = (e: TouchEvent) => {
      const s = g
      g = null
      if (!s?.pull) return
      const speed = s.dy / Math.max(1, e.timeStamp - s.t0)
      if (s.dy > PULL_CLOSE_PX || (s.dy > FLICK.px && speed > FLICK.speed)) close.current()
      else box.style.transition = box.style.transform = ''
    }
    box.addEventListener('touchstart', start, { passive: true })
    box.addEventListener('touchmove', move, { passive: false })
    box.addEventListener('touchend', end)
    box.addEventListener('touchcancel', end)
    return () => {
      box.removeEventListener('touchstart', start)
      box.removeEventListener('touchmove', move)
      box.removeEventListener('touchend', end)
      box.removeEventListener('touchcancel', end)
    }
  }, [ref, on])
}
