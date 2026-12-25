import { useCallback, useEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Menu, Radio } from 'lucide-react'
import Sidebar from './sidebar.tsx'
import Footer from '../components/core/footer.tsx'
import { appConfig } from '../config/index.ts'

// Default layout for the app: sidebar navigation + page content + persistent footer.
// Below `md`, the sidebar becomes a slide-in drawer opened from this bar's hamburger button.
export default function RegularLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  // Closing hands focus back to the button that opened the drawer, or keyboard users land on <body>.
  const closeSidebar = useCallback(() => {
    setSidebarOpen(false)
    menuButton.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeSidebar()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen, closeSidebar])

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      <header className="flex md:hidden items-center gap-2.5 px-3 h-12 shrink-0 bg-[var(--glass-bg)] border-b border-[var(--glass-border)]">
        <button
          ref={menuButton}
          onClick={() => setSidebarOpen(true)}
          aria-expanded={sidebarOpen}
          aria-label="Open menu"
          className="pressable flex h-11 w-11 items-center justify-center -ml-2.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-800)] hover:text-[var(--text-primary)] transition-colors"
        >
          <Menu size={18} />
        </button>
        <div className="flex items-center justify-center w-6 h-6 rounded-md bg-[var(--bg-800)] border border-[var(--border-strong)]">
          <Radio size={12} className="text-[var(--accent)]" />
        </div>
        <span className="text-sm font-bold text-[var(--text-primary)]">{appConfig.name}</span>
      </header>

      {/* Sidebar + page content share the remaining height; the footer is always visible below. */}
      <div className="flex flex-1 min-h-0 relative">
        {/* Always mounted so the dim fades out as well as in. */}
        <div
          onClick={closeSidebar}
          className={`drawer-scrim fixed inset-0 bg-black/60 z-[55] md:hidden ${sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          aria-hidden="true"
        />
        <Sidebar open={sidebarOpen} onClose={closeSidebar} />
        <main id="main" tabIndex={-1} className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <Outlet />
        </main>
      </div>
      <Footer />
    </div>
  )
}
