import { AnimatePresence, motion } from 'framer-motion'
import { Suspense, lazy } from 'react'
import { HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'

const StoryPage = lazy(() => import('./pages/StoryPage'))
const TheaterPage = lazy(() => import('./pages/TheaterPage'))
const WhatIfPage = lazy(() => import('./pages/WhatIfPage'))
const GhostsPage = lazy(() => import('./pages/GhostsPage'))
const EvidencePage = lazy(() => import('./pages/EvidencePage'))

const NAV = [
  { to: '/story', label: 'Story' },
  { to: '/theater', label: 'Theater' },
  { to: '/what-if', label: 'What-If' },
  { to: '/ghosts', label: 'Ghosts' },
  { to: '/evidence', label: 'Evidence' },
]

function AnimatedRoutes() {
  const location = useLocation()
  const section = location.pathname.split('/')[1] || 'story'
  return (
    <AnimatePresence mode="wait">
      <motion.div key={section} className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
        <Suspense fallback={<div className="status-center">Loading…</div>}>
          <Routes location={location}>
            <Route path="/" element={<Navigate to="/story" replace />} />
            <Route path="/story" element={<StoryPage />} />
            <Route path="/theater" element={<TheaterPage />} />
            <Route path="/theater/:playId" element={<TheaterPage />} />
            <Route path="/what-if" element={<WhatIfPage />} />
            <Route path="/ghosts" element={<GhostsPage />} />
            <Route path="/evidence" element={<EvidencePage />} />
            <Route path="*" element={<Navigate to="/story" replace />} />
          </Routes>
        </Suspense>
      </motion.div>
    </AnimatePresence>
  )
}

/** The data credit floats over the full-screen 3D pages; scrolling pages print it at their end instead. */
function FooterCredit() {
  const { pathname } = useLocation()
  if (!pathname.startsWith('/theater') && !pathname.startsWith('/what-if')) return null
  return (
    <footer className="footer-credit">
      Data: NFL Big Data Bowl 2026 (NFL Next Gen Stats via Kaggle), CC BY-NC 4.0, non-commercial use. Players: Quaternius Universal Animation Library (CC0). Not affiliated with the NFL.
    </footer>
  )
}

export default function App() {
  return (
    <HashRouter>
      <div className="shell">
        <header className="topbar">
          <Link className="brand" to="/story">
            <span className="brand-mark" />
            Ghost <em>Snap</em>
          </Link>
          <nav className="nav">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to}>
                {n.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <AnimatedRoutes />
        <FooterCredit />
      </div>
    </HashRouter>
  )
}
