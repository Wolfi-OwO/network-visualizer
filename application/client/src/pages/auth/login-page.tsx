import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Radio, LogIn, ArrowRight } from 'lucide-react'
import { auth, type ProvidersInfo } from '../../lib/api/index.ts'
import { useAuth } from '../../context/auth-context.tsx'
import { appConfig } from '../../config/index.ts'

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.3-4 6.9-9.9 6.9-17z"
      />
      <path
        fill="#FBBC05"
        d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.6 2.3-8.7 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
      />
    </svg>
  )
}

function MicrosoftLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  )
}

/** A small network that is already running: two packets cross it in opposite directions, so the first screen shows
 * what the app does instead of describing it. */
function TopologyPreview() {
  const node = (x: number, y: number, label: string, sub: string, stroke: string) => (
    <g>
      <rect
        x={x - 24}
        y={y - 15}
        width="48"
        height="30"
        rx="7"
        fill="var(--bg-800)"
        stroke={stroke}
        strokeWidth="1.5"
      />
      <text
        x={x}
        y={y + 4}
        textAnchor="middle"
        fontSize="12"
        fontWeight="600"
        fill="var(--text-primary)"
      >
        {label}
      </text>
      <text x={x} y={y + 30} textAnchor="middle" fontSize="12" fill="var(--text-muted)">
        {sub}
      </text>
    </g>
  )
  const link = (a: [number, number], b: [number, number]) => (
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--border-strong)" strokeWidth="1.5" />
  )
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-900)] p-4">
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          .nv-login-pkt { offset-rotate: 0deg; animation: nv-login-travel 4.8s linear infinite; }
          .nv-login-pkt.back { animation-delay: -2.4s; animation-direction: reverse; }
        }
        @keyframes nv-login-travel { from { offset-distance: 0%; } to { offset-distance: 100%; } }
      `}</style>
      <svg
        viewBox="0 0 420 270"
        role="img"
        aria-label="A small network: one router, two switches and four hosts, with packets travelling between them"
        className="w-full h-auto"
      >
        {link([210, 40], [110, 130])}
        {link([210, 40], [310, 130])}
        {link([110, 130], [60, 220])}
        {link([110, 130], [160, 220])}
        {link([310, 130], [260, 220])}
        {link([310, 130], [360, 220])}
        <circle
          className="nv-login-pkt"
          r="5"
          fill="var(--live)"
          style={{ offsetPath: "path('M60 220 L110 130 L210 40 L310 130 L360 220')" }}
        />
        <circle
          className="nv-login-pkt back"
          r="5"
          fill="var(--accent)"
          style={{ offsetPath: "path('M60 220 L110 130 L210 40 L310 130 L360 220')" }}
        />
        {node(210, 40, 'Router', 'core-rtr', 'var(--accent)')}
        {node(110, 130, 'Switch', 'sw-1', 'var(--accent-2)')}
        {node(310, 130, 'Switch', 'sw-2', 'var(--accent-2)')}
        {node(60, 220, 'PC', '10.0.1.10', 'var(--border-strong)')}
        {node(160, 220, 'PC', '10.0.1.11', 'var(--border-strong)')}
        {node(260, 220, 'PC', '10.0.2.10', 'var(--border-strong)')}
        {node(360, 220, 'Server', '10.0.2.20', 'var(--border-strong)')}
      </svg>
    </div>
  )
}

export default function LoginPage() {
  const navigate = useNavigate()
  const { user, refresh } = useAuth()
  const [info, setInfo] = useState<ProvidersInfo | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    auth
      .providers()
      .then((r) => setInfo(r.data))
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (user) navigate('/', { replace: true })
  }, [user, navigate])
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('error')
    if (fromUrl) setError(fromUrl)
  }, [])

  const devLogin = async () => {
    if (!email.trim()) {
      setError('Enter an email')
      return
    }
    setBusy(true)
    setError('')
    try {
      await auth.devLogin(email.trim(), name.trim() || undefined)
      await refresh()
      navigate('/', { replace: true })
    } catch {
      setError('Login failed')
    } finally {
      setBusy(false)
    }
  }

  const providerButton =
    'flex items-center justify-center gap-3 w-full h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-900)] text-sm font-medium text-[var(--text-primary)] transition-[background-color,border-color,transform] duration-200 hover:bg-[var(--bg-800)] hover:border-[var(--text-muted)] active:scale-[0.98]'

  return (
    <main id="main" tabIndex={-1} className="h-full w-full overflow-y-auto bg-[var(--bg-950)]">
      <div className="min-h-full grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {/* What the app does, shown running */}
        <section className="hidden lg:flex flex-col justify-between px-12 xl:px-16 py-10 border-r border-[var(--border)] bg-[var(--bg-900)] 3xl:pl-[max(4rem,calc(100%-48rem))]">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--bg-800)] border border-[var(--border-strong)]">
              <Radio size={18} className="text-[var(--accent)]" />
            </div>
            <span className="text-base font-semibold text-[var(--text-primary)]">
              {appConfig.name}
            </span>
          </div>

          <div className="max-w-xl">
            <h1 className="text-4xl xl:text-5xl font-semibold leading-[1.08] tracking-tight text-[var(--text-primary)]">
              Draw the network. Watch the packets move.
            </h1>
            <ul className="mt-6 space-y-2.5 text-[0.9375rem] leading-relaxed text-[var(--text-secondary)]">
              <li>
                <span className="font-semibold text-[var(--accent)]">Design</span> routers, switches
                and hosts on a canvas, with VLANs and firewall rules.
              </li>
              <li>
                <span className="font-semibold text-[var(--live)]">Simulate</span> a packet hop by
                hop and read it in a Wireshark-style capture.
              </li>
              <li>
                <span className="font-semibold text-[var(--accent-2)]">Calculate</span> subnets and
                CIDR blocks next to the same plan.
              </li>
            </ul>
            <div className="mt-8">
              <TopologyPreview />
            </div>
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            Your topologies are private to your account.
          </p>
        </section>

        {/* Sign in */}
        <section className="flex items-center justify-center px-5 py-10 sm:px-10 3xl:justify-start 3xl:pl-24">
          <div className="animate-rise w-full max-w-sm">
            <div className="lg:hidden flex items-center gap-2.5 mb-8">
              <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--bg-800)] border border-[var(--border-strong)]">
                <Radio size={18} className="text-[var(--accent)]" />
              </div>
              <span className="text-base font-semibold text-[var(--text-primary)]">
                {appConfig.name}
              </span>
            </div>

            <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Sign in
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Pick up your workspace where you left it.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-5 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-400"
              >
                {error}
              </div>
            )}

            <div className="mt-6 space-y-3">
              {info?.providers.includes('google') && (
                <a href={auth.oauthUrl('google')} className={providerButton}>
                  <GoogleLogo /> Continue with Google
                </a>
              )}
              {info?.providers.includes('microsoft') && (
                <a href={auth.oauthUrl('microsoft')} className={providerButton}>
                  <MicrosoftLogo /> Continue with Microsoft
                </a>
              )}
              {info && info.providers.length === 0 && !info.devLogin && (
                <p className="text-sm text-[var(--text-muted)]">
                  Sign-in is not set up on this server. You can still use it without an account.
                </p>
              )}
            </div>

            {info?.devLogin && (
              <>
                <div className="flex items-center gap-3 my-6">
                  <div className="flex-1 h-px bg-[var(--border)]" />
                  <span className="text-xs text-[var(--text-muted)]">or local login</span>
                  <div className="flex-1 h-px bg-[var(--border)]" />
                </div>
                <div className="space-y-3">
                  <label className="block text-xs text-[var(--text-secondary)]">
                    Email
                    <input
                      className="input w-full mt-1.5 text-sm"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                    />
                  </label>
                  <label className="block text-xs text-[var(--text-secondary)]">
                    Display name
                    <input
                      className="input w-full mt-1.5 text-sm"
                      placeholder="Optional"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                    />
                  </label>
                  <button
                    onClick={devLogin}
                    disabled={busy}
                    className="btn-primary w-full justify-center h-11"
                  >
                    <LogIn size={14} /> {busy ? 'Signing in…' : 'Continue'}
                  </button>
                </div>
              </>
            )}

            <div className="flex items-center gap-3 my-6">
              <div className="flex-1 h-px bg-[var(--border)]" />
              <span className="text-xs text-[var(--text-muted)]">or</span>
              <div className="flex-1 h-px bg-[var(--border)]" />
            </div>

            <button
              onClick={() => navigate('/')}
              className="group flex items-center justify-between w-full rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-3 text-left transition-colors duration-200 hover:border-[var(--accent)] hover:bg-[var(--bg-900)]"
            >
              <span>
                <span className="block text-sm font-medium text-[var(--text-primary)]">
                  Try it without an account
                </span>
                <span className="block mt-0.5 text-xs text-[var(--text-muted)]">
                  Your plan stays in this browser.
                </span>
              </span>
              <ArrowRight
                size={16}
                className="text-[var(--text-muted)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--accent)]"
              />
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
