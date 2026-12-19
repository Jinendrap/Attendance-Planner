import { useRef } from 'react'

// Swipe left / right on a touch screen. Mostly-vertical drags (scrolling) are ignored, and so are
// touches that start in a text box, a window, or something that scrolls sideways.
// stop: keep the swipe to this element, so a swipe area around it does not react as well.
// sideways: false lets the swipe work even where the content scrolls a little sideways (the calendar).
// drag: the element follows the finger, then slides away (or springs back) before onLeft / onRight runs.
const SKIP = 'input,textarea,select,.backdrop,.modal'
const OUT_MS = 140

const scrollsSideways = (el, root) => {
  for (let n = el; n && n !== root; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true
  }
  return false
}

const motionOff = () => document.documentElement.dataset.motion === 'off'

const rest = (el) => { el.style.transition = 'none'; el.style.transform = ''; el.style.opacity = '' }

export default function useSwipe({ onLeft, onRight, min = 56, stop = false, sideways = true, drag = false }) {
  const start = useRef(null)
  const dragging = useRef(false)
  return {
    onTouchStart: (e) => {
      if (stop) e.stopPropagation()
      const t = e.touches[0]
      dragging.current = false
      start.current = e.touches.length === 1 && !e.target.closest?.(SKIP) && !(sideways && scrollsSideways(e.target, e.currentTarget))
        ? { x: t.clientX, y: t.clientY, at: Date.now() } : null
    },
    onTouchMove: (e) => {
      const s = start.current
      if (!drag || !s || motionOff()) return
      const dx = e.touches[0].clientX - s.x
      const dy = e.touches[0].clientY - s.y
      if (!dragging.current) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start.current = null; return }
        if (Math.abs(dx) < 10) return
        dragging.current = true
      }
      const el = e.currentTarget
      el.style.transition = 'none'
      el.style.transform = `translateX(${dx * 0.6}px)`
      el.style.opacity = String(1 - Math.min(Math.abs(dx) / 500, 0.35))
    },
    onTouchEnd: (e) => {
      if (stop) e.stopPropagation()
      const s = start.current
      const wasDragging = dragging.current
      start.current = null
      dragging.current = false
      if (!s || !e.changedTouches.length) return
      const el = e.currentTarget
      const dx = e.changedTouches[0].clientX - s.x
      const dy = e.changedTouches[0].clientY - s.y
      const commit = Math.abs(dx) >= min && Math.abs(dx) > Math.abs(dy) * 1.6 && (drag || Date.now() - s.at < 900)
      const next = dx < 0 ? onLeft : onRight
      if (commit && !wasDragging) next()
      else if (commit) {
        el.style.transition = `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in`
        el.style.transform = `translateX(${dx < 0 ? -72 : 72}px)`
        el.style.opacity = '0'
        setTimeout(() => { rest(el); next() }, OUT_MS)
      } else if (wasDragging) {
        el.style.transition = 'transform .3s cubic-bezier(.22, 1, .36, 1), opacity .3s'
        el.style.transform = ''
        el.style.opacity = ''
      }
    },
    onTouchCancel: (e) => {
      start.current = null
      if (dragging.current) { dragging.current = false; rest(e.currentTarget) }
    },
  }
}
