import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

// ---- Light / dark theme (remembered on this device) ----
const KEY = 'cap_theme'

function initialTheme() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* ignore */ }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState(initialTheme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0b0c' : '#e5e4e2')
    try { localStorage.setItem(KEY, theme) } catch { /* ignore */ }
  }, [theme])
  // The whole page cross-fades to the other theme (browsers without View Transitions just switch).
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    if (document.startViewTransition && document.documentElement.dataset.motion !== 'off') {
      document.startViewTransition(() => {
        document.documentElement.dataset.theme = next
        flushSync(() => setTheme(next))
      })
    } else setTheme(next)
  }
  return [theme, toggle]
}

// ---- Motion: Medium, A lot or Off (remembered on this device; starts Off if the system asks for reduced motion) ----
const MOTION_KEY = 'cap_motion'
export const MOTIONS = [['medium', 'Medium'], ['lot', 'A lot'], ['off', 'Off']]

function initialMotion() {
  try {
    const saved = localStorage.getItem(MOTION_KEY)
    if (MOTIONS.some(([id]) => id === saved)) return saved
  } catch { /* ignore */ }
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'medium'
}

export function useMotion() {
  const [motion, setMotion] = useState(initialMotion)
  useEffect(() => { document.documentElement.dataset.motion = motion }, [motion])
  const cycle = () => setMotion((cur) => {
    const next = MOTIONS[(MOTIONS.findIndex(([id]) => id === cur) + 1) % MOTIONS.length][0]
    try { localStorage.setItem(MOTION_KEY, next) } catch { /* ignore */ }
    return next
  })
  return [motion, cycle]
}

const CARD_STATS_KEY = 'cap_card_stats'

// Off by default: the ID card can be on a screen that other people see.
export function useCardStats() {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(CARD_STATS_KEY) === '1' } catch { return false } })
  const toggle = () => setOn((cur) => {
    try { localStorage.setItem(CARD_STATS_KEY, cur ? '0' : '1') } catch { /* ignore */ }
    return !cur
  })
  return [on, toggle]
}

// A quick wave of colour from the tap point on the Present / Absent buttons.
export function useTapWave() {
  useEffect(() => {
    const onDown = (e) => {
      const b = e.target.closest?.('.choice, .cs-act')
      if (!b || b.disabled || b.classList.contains('on') || document.documentElement.dataset.motion === 'off') return
      const r = b.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      b.style.setProperty('--wx', `${x}px`)
      b.style.setProperty('--wy', `${y}px`)
      b.style.setProperty('--ws', String(Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) / 5))
      delete b.dataset.wave
      void b.offsetWidth
      b.dataset.wave = '1'
      b.addEventListener('animationend', () => { delete b.dataset.wave }, { once: true })
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [])
}

// The sticky header gets smaller and more see-through as the page scrolls (0 at the top, 1 after 90px).
export function useHeaderShrink(ref) {
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const off = document.documentElement.dataset.motion === 'off'
      el.style.setProperty('--hp', off ? '0' : String(Math.min(1, Math.max(0, window.scrollY / 90)).toFixed(3)))
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [ref])
}

export function Eyes() {
  const ref = useRef(null)
  useEffect(() => {
    const look = (e) => {
      if (e.pointerType !== 'mouse' || !ref.current) return
      ref.current.querySelectorAll('.eye').forEach((eye) => {
        const r = eye.getBoundingClientRect()
        const dx = e.clientX - (r.left + r.width / 2)
        const dy = e.clientY - (r.top + r.height / 2)
        const d = Math.hypot(dx, dy) || 1
        const reach = Math.min(3.5, d / 18)
        eye.firstChild.style.transform = `translate(${(dx / d) * reach}px, ${(dy / d) * reach}px)`
      })
    }
    window.addEventListener('pointermove', look)
    return () => window.removeEventListener('pointermove', look)
  }, [])
  return (
    <span className="eyes" ref={ref} aria-hidden="true">
      <span className="eye"><i /></span>
      <span className="eye"><i /></span>
    </span>
  )
}

export function Roll({ children }) {
  const t = String(children)
  return <span className="roll" data-t={t}><span>{t}</span></span>
}

export function LiveClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(id)
  }, [])
  const tz = { timeZone: 'Asia/Kolkata' }
  const time = new Intl.DateTimeFormat('en-GB', { ...tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const day = new Intl.DateTimeFormat('en-GB', { ...tz, weekday: 'short' }).format(now)
  const date = new Intl.DateTimeFormat('en-GB', { ...tz, day: 'numeric', month: 'short' }).format(now)
  return (
    <span className="clock" aria-label={`${day} ${date}, ${time}`}>
      <span><span className="clock-day">{day} </span>{date} • {time}</span>
    </span>
  )
}

export function ThemeToggle({ theme, onToggle }) {
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button className="iconbtn" onClick={onToggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
      </svg>
    </button>
  )
}

export function FidgetButton({ onClick }) {
  return (
    <button className="iconbtn ghost fidgetbtn" onClick={onClick} aria-label="Play with the ID card" title="Play with the ID card">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9.5 2.5L12 8l2.5-5.5" /><rect x="6.5" y="8" width="11" height="14" rx="3" /><path d="M10 12.5h4" />
      </svg>
    </button>
  )
}

const ICONS = {
  overview: <><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  attendance: <path d="M5 20v-8M12 20V5M19 20v-5" />,
  tasks: <path d="M4 12.5l5 5L20 6.5" />,
  more: <path d="M4 7h16M4 12h16M4 17h16" />,
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

const QUICK = [['overview', 'Overview'], ['calendar', 'Calendar'], ['attendance', 'Attendance'], ['tasks', 'Tasks']]

export function BottomNav({ view, onGo, onMore, pendingCount }) {
  const inQuick = QUICK.some(([id]) => id === view)
  const nav = useRef(null)
  const [pill, setPill] = useState(null)
  useLayoutEffect(() => {
    const place = () => {
      const on = nav.current?.querySelector('button.on')
      if (on) setPill({ x: on.offsetLeft, w: on.offsetWidth })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(nav.current)
    return () => ro.disconnect()
  }, [view])
  return (
    <nav className="bnav" aria-label="Main" ref={nav}>
      {pill && <i className="bnav-pill" aria-hidden="true" style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} />}
      {QUICK.map(([id, label]) => (
        <button key={id} className={view === id ? 'on' : ''} onClick={() => onGo(id)} aria-current={view === id ? 'page' : undefined}>
          <Icon name={id} />{label}
        </button>
      ))}
      <button className={!inQuick ? 'on' : ''} onClick={onMore}>
        <Icon name="more" />Menu
        {pendingCount > 0 && <i className="pip" aria-label={`${pendingCount} to mark`} />}
      </button>
    </nav>
  )
}

export function NavMenu({ items, view, onGo, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="drawer-top">
        <span className="eyebrow">Menu</span>
        <button className="iconbtn" onClick={onClose} aria-label="Close menu">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <nav className="drawer-links">
        {items.map((it, i) => (
          <button key={it.id} className={`dlink ${view === it.id ? 'on' : ''}`} style={{ animationDelay: `${i * 40}ms` }} onClick={() => onGo(it.id)}>
            <Roll>{it.label}</Roll>{it.badge ? <sup className="count">{it.badge}</sup> : null}
          </button>
        ))}
      </nav>
    </div>
  )
}
