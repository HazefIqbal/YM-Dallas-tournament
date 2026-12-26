import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { HashRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { Shell } from './components/Shell'
import { buttonClass, Empty, FeedbackProvider, Loading } from './components/ui'
import { HistoryPage } from './features/public/HistoryPage'
import { HomePage } from './features/public/HomePage'
import { LivePage } from './features/public/LivePage'
import { TournamentPage } from './features/public/TournamentPage'
import { isConfigured } from './lib/supabase'

const AdminApp = lazy(() => import('./features/admin/AdminApp'))
const DisplayPage = lazy(() => import('./features/display/DisplayPage').then((m) => ({ default: m.DisplayPage })))

function ScrollToTop() {
  const { pathname } = useLocation()
  // Braces matter: scrollTo returns a promise in newer browsers, and effects must not return one.
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return null
}
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <Empty title="This page stopped working" action={<button type="button" className={buttonClass('primary')} onClick={() => location.reload()}>Reload</button>}>Reloading usually fixes it. Saved scores are safe.</Empty>
  }
}

export function App() {
  if (!isConfigured) return <Empty title="Almost ready">This copy of the site is not connected to a database. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, as described in the README, then rebuild.</Empty>
  return (
    <ErrorBoundary>
      <FeedbackProvider>
        <HashRouter>
          <ScrollToTop />
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/live" element={<LivePage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/t/:slug" element={<TournamentPage />} />
              <Route path="/t/:slug/display" element={<DisplayPage />} />
              <Route path="/admin/*" element={<AdminApp />} />
              <Route path="*" element={<Shell><Empty title="Page not found" action={<Link to="/" className={buttonClass('primary')}>Go home</Link>}>That link does not lead anywhere.</Empty></Shell>} />
            </Routes>
          </Suspense>
        </HashRouter>
      </FeedbackProvider>
    </ErrorBoundary>
  )
}
