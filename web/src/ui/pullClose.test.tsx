import { render } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { slideAway, SLIDE_MS, usePullClose } from './pullClose'

// T931: the phone's document closes when pulled down from its top; anywhere else a pull scrolls it as before.
function Doc({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLElement | null>(null)
  usePullClose(ref, true, onClose)
  return (
    <section ref={ref} data-testid="sheet">
      <header>D1</header>
      <div data-testid="body" style={{ overflowY: 'auto' }}>
        <p data-testid="text">Text</p>
        <svg className="touch-none" data-testid="lasso" />
      </div>
    </section>
  )
}

let now = 0
const touch = (el: Element, type: string, y: number, x = 10) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] })
  Object.defineProperty(e, 'timeStamp', { value: (now += 100) })
  el.dispatchEvent(e)
  return e
}
const pull = (el: Element, ys: number[], x = 10) => {
  touch(el, 'touchstart', ys[0], x)
  const moves = ys.slice(1).map((y) => touch(el, 'touchmove', y, x))
  touch(el, 'touchend', ys[ys.length - 1], x)
  return moves
}

describe('pulling the document down from its top', () => {
  test('far enough closes it, and the page does not bounce meanwhile', () => {
    const onClose = vi.fn()
    const { getByTestId } = render(<Doc onClose={onClose} />)
    const moves = pull(getByTestId('text'), [100, 110, 160, 220])
    expect(moves.every((e) => e.defaultPrevented)).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('a short pull slides it back', () => {
    const onClose = vi.fn()
    const { getByTestId } = render(<Doc onClose={onClose} />)
    pull(getByTestId('text'), [100, 110, 130, 150])
    expect(onClose).not.toHaveBeenCalled()
    expect(getByTestId('sheet').style.transform).toBe('')
  })

  // r1558: let go of, it slides on out of the screen and the dim fades before it closes
  test('closing slides it out first', () => {
    vi.useFakeTimers()
    const box = document.createElement('section')
    const dim = document.createElement('div')
    const onClose = vi.fn()
    slideAway(box, dim, onClose)
    expect(box.style.transform).toBe('translateY(100%)')
    expect(box.style.transition).toContain('transform')
    expect(dim.style.backgroundColor).toBe('transparent')
    expect(onClose).not.toHaveBeenCalled()
    vi.advanceTimersByTime(SLIDE_MS)
    expect(onClose).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  test('scrolled down, a pull scrolls the document instead', () => {
    const onClose = vi.fn()
    const { getByTestId } = render(<Doc onClose={onClose} />)
    getByTestId('body').scrollTop = 40
    const moves = pull(getByTestId('text'), [100, 110, 200, 300])
    expect(moves.some((e) => e.defaultPrevented)).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
  })

  test('pushing up, a sideways drag and the circle being drawn leave it alone', () => {
    const onClose = vi.fn()
    const { getByTestId } = render(<Doc onClose={onClose} />)
    pull(getByTestId('text'), [300, 290, 200, 100])
    touch(getByTestId('text'), 'touchstart', 100, 10)
    touch(getByTestId('text'), 'touchmove', 105, 60)
    touch(getByTestId('text'), 'touchmove', 300, 60)
    touch(getByTestId('text'), 'touchend', 300, 60)
    pull(getByTestId('lasso'), [100, 110, 200, 300])
    expect(onClose).not.toHaveBeenCalled()
  })
})
