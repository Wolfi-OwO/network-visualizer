import type { Dispatch, SetStateAction } from 'react'
import { useAuth } from '../../context/auth-context.tsx'
import { SaveButton, type SaveState } from './save-button.tsx'
import '@xyflow/react/dist/style.css'
import {
  RefreshCw,
  Trash2,
  GraduationCap,
  Hammer,
  Globe2,
  Activity,
  Undo2,
  Redo2,
  ShieldCheck,
  TerminalSquare,
  Download,
  History,
  Layers,
  MoreHorizontal,
  SlidersHorizontal,
  Box,
  Zap, Wrench, Radar, Share2,
} from 'lucide-react'
import { useMedia } from '../../hooks/use-media.ts'
import type { NetworkTopology, NetworkNode as NetNode } from '../../types/index.ts'
import { network as networkApi } from '../../lib/api/index.ts'
import { useAmbientSettings, useAnalyzerState } from './use-ambient-settings.ts'
import { MenuItem, StatusPill } from './builder-chrome.tsx'
import type { StatusMessage } from './network-builder-page.reducer.ts'
import { AMBIENT_PROTOCOLS } from './ambient-traffic.ts'

type ToolbarProps = {
  topology: NetworkTopology | null
  status: StatusMessage | null
  user: ReturnType<typeof useAuth>['user']
  selectedNode: NetNode | null
  ambient: ReturnType<typeof useAmbientSettings>
  analyzer: ReturnType<typeof useAnalyzerState>
  canUndo: boolean
  canRedo: boolean
  undo: () => void
  redo: () => void
  liveMode: boolean
  difficulty: 'standard' | 'realistic'
  setDifficulty: (d: 'standard' | 'realistic') => void
  viewMode: '2d' | '3d'
  setViewMode: (v: '2d' | '3d') => void
  setLiveMode: Dispatch<SetStateAction<boolean>>
  menuOpen: boolean
  setMenuOpen: Dispatch<SetStateAction<boolean>>
  saveState: SaveState
  handleSave: () => Promise<void>
  handleDeleteSelected: () => void
  handleReset: () => void
  handleStartBuild: () => void
  guidedActive: boolean
  showValidation: boolean
  showState: boolean
  showVersions: boolean
  setShowValidation: Dispatch<SetStateAction<boolean>>
  setShowState: Dispatch<SetStateAction<boolean>>
  setShowVersions: Dispatch<SetStateAction<boolean>>
  setShowTutorial: Dispatch<SetStateAction<boolean>>
  setShowExamples: Dispatch<SetStateAction<boolean>>
  onOpenTickets: () => void
  onOpenOwnNetwork: () => void
  onShare: () => void
}

/** The builder's top bar: history, live mode, traffic mix, analyzer, save and the "More" menu. */
export function BuilderToolbar({
  topology,
  status,
  user,
  selectedNode,
  ambient,
  analyzer,
  canUndo,
  canRedo,
  undo,
  redo,
  liveMode,
  setLiveMode,
  difficulty,
  setDifficulty,
  viewMode,
  setViewMode,
  menuOpen,
  setMenuOpen,
  saveState,
  handleSave,
  handleDeleteSelected,
  handleReset,
  handleStartBuild,
  guidedActive,
  showValidation,
  showState,
  showVersions,
  setShowValidation,
  setShowState,
  setShowVersions,
  setShowTutorial,
  setShowExamples,
  onOpenTickets,
  onOpenOwnNetwork,
  onShare,
}: ToolbarProps) {
  const {
    enabledProtocols,
    setEnabledProtocols,
    trafficVolume,
    setTrafficVolume,
    trafficPanelOpen,
    setTrafficPanelOpen,
  } = ambient
  const { inspectorOpen, setInspectorOpen } = analyzer
  const compact = useMedia('(max-width: 767px), (max-height: 500px)')

  return (
    <div className="relative z-30 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--glass-bg)] border-b border-[var(--glass-border)] shrink-0">
      {/* A line of its own on phones: a long status arriving later must not push the buttons down. */}
      <div className="flex h-4 items-center gap-2 min-w-0 max-sm:w-full">
        <h1 className="text-xs font-semibold text-[var(--text-primary)] truncate">
          {topology?.name ?? 'Network Builder'}
        </h1>
        {status && <StatusPill status={status} />}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 min-w-0 max-w-full">
        {!compact && (
          <>
            <button
              onClick={undo}
              disabled={!canUndo}
              className="btn-ghost !px-2"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={12} />
            </button>
            <button
              onClick={redo}
              disabled={!canRedo}
              className="btn-ghost !px-2"
              title="Redo (Ctrl+Shift+Z)"
            >
              <Redo2 size={12} />
            </button>
            <div
              className="flex items-center rounded-[4px] border border-[var(--border-strong)] p-0.5"
              role="group"
              aria-label="Difficulty"
            >
              {(['standard', 'realistic'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={difficulty === d}
                  onClick={() => setDifficulty(d)}
                  title={
                    d === 'standard'
                      ? 'Standard: devices run whenever they are switched on'
                      : 'Realistic: devices need power from a grid, generator or solar through transformers, breakers and UPS'
                  }
                  className={[
                    'rounded-[3px] px-2 py-0.5 text-xs font-medium transition-colors pointer-coarse:min-h-10',
                    difficulty === d
                      ? 'bg-[var(--accent)] text-[var(--bg-950)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {d === 'standard' ? 'Standard' : 'Realistic'}
                </button>
              ))}
            </div>
            <div
              className="flex items-center rounded-[4px] border border-[var(--border-strong)] p-0.5"
              role="group"
              aria-label="View"
            >
              {(['2d', '3d'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={viewMode === v}
                  onClick={() => setViewMode(v)}
                  title={
                    v === '2d' ? 'Flat diagram: edit here' : 'Isometric 3D view of the same network'
                  }
                  className={[
                    'rounded-[3px] px-2 py-0.5 text-xs font-medium transition-colors pointer-coarse:min-h-10',
                    viewMode === v
                      ? 'bg-[var(--accent)] text-[var(--bg-950)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {v.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        )}
        <button
          onClick={() => setLiveMode((v) => !v)}
          className={liveMode ? 'btn-primary' : 'btn-ghost'}
          title="Toggle live background traffic (hosts request DHCP automatically either way)"
        >
          <Activity size={12} />
          Live{liveMode && <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />}
        </button>
        <div className="relative">
          <button
            onClick={() => setTrafficPanelOpen((v) => !v)}
            className={[
              'btn-ghost !px-2',
              trafficPanelOpen ? 'bg-white/15 border-white/25 text-[var(--text-primary)]' : '',
            ].join(' ')}
            title="Ambient traffic settings — volume & protocol mix"
          >
            <SlidersHorizontal size={12} />
          </button>
          {trafficPanelOpen && (
            <>
              <div
                onClick={() => setTrafficPanelOpen(false)}
                aria-hidden="true"
                className="fixed inset-0 z-40"
              />
              <div
                className="pop-in [--pop-origin:top_right] rounded-lg shadow-2xl p-3"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  zIndex: 50,
                  width: 256,
                  background: 'var(--bg-800)',
                  border: '1px solid var(--border)',
                }}
              >
                <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                  Live traffic
                </div>

                <div className="flex items-center gap-1.5 mb-3">
                  <span className="text-xs text-[var(--text-muted)] shrink-0">Volume</span>
                  <div className="flex rounded overflow-hidden border border-white/10 flex-1">
                    {(['low', 'medium', 'high'] as const).map((v) => (
                      <button
                        key={v}
                        onClick={() => setTrafficVolume(v)}
                        className={[
                          'flex-1 px-2 py-1 text-xs font-medium capitalize transition-colors border-r border-white/10 last:border-r-0',
                          trafficVolume === v
                            ? 'bg-[var(--accent)] text-[var(--bg-950)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/10',
                        ].join(' ')}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                  {AMBIENT_PROTOCOLS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={enabledProtocols[key]}
                        onChange={() =>
                          setEnabledProtocols((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        className="w-3 h-3 accent-[var(--accent)]"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
        {!compact && (
          <button
            onClick={() => setInspectorOpen((v) => !v)}
            className={inspectorOpen ? 'btn-primary' : 'btn-ghost'}
            title="Packet analyzer — freeze traffic and click any packet to decode it (Wireshark-style)"
          >
            <Layers size={12} />
            Analyze
          </button>
        )}
        <div data-tour="toolbar" className="flex items-center gap-2">
          <button type="button" className="btn-ghost max-lg:!hidden" onClick={onOpenTickets}>
            <Wrench size={13} className="text-[var(--yellow)]" /> Fix a network
          </button>
          <button type="button" className="btn-ghost max-lg:!hidden" onClick={onShare}>
            <Share2 size={13} className="text-[var(--accent-2)]" /> Share
          </button>
          <SaveButton
            state={saveState}
            onClick={handleSave}
            title={
              user
                ? 'Save to your account (Ctrl+S)'
                : 'Save in this browser (Ctrl+S). Sign in to keep it with your account.'
            }
          />
          {selectedNode && !compact && (
            <button onClick={handleDeleteSelected} className="btn-danger">
              <Trash2 size={11} />
              Delete
            </button>
          )}

          {/* More: Tutorial, Build, Validate, State, Versions, Export, Reset */}
          <div className="relative pl-2 ml-0.5 border-l border-white/10">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className={[
                'btn-ghost !px-2',
                menuOpen ? 'bg-white/15 border-white/25 text-[var(--text-primary)]' : '',
              ].join(' ')}
              title="More actions"
            >
              <MoreHorizontal size={14} />
            </button>
            {menuOpen && (
              <>
                <div
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                  className="fixed inset-0 z-40"
                />
                <div
                  className="pop-in [--pop-origin:top_right] max-h-[60dvh] overflow-y-auto rounded-lg shadow-2xl p-1.5 flex flex-col gap-0.5"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    zIndex: 50,
                    width: 224,
                    background: 'var(--bg-800)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {/* On a phone the toolbar is one row, so the rest of it lives here. */}
                  {compact && (
                    <>
                      <MenuItem icon={Undo2} label="Undo" disabled={!canUndo} onClick={undo} />
                      <MenuItem icon={Redo2} label="Redo" disabled={!canRedo} onClick={redo} />
                      <MenuItem
                        icon={Box}
                        label={viewMode === '2d' ? '3D view' : '2D view'}
                        onClick={() => {
                          setViewMode(viewMode === '2d' ? '3d' : '2d')
                          setMenuOpen(false)
                        }}
                      />
                      <MenuItem
                        icon={Zap}
                        label={difficulty === 'standard' ? 'Realistic power' : 'Standard power'}
                        onClick={() => {
                          setDifficulty(difficulty === 'standard' ? 'realistic' : 'standard')
                          setMenuOpen(false)
                        }}
                      />
                      <MenuItem
                        icon={Layers}
                        label="Analyze packets"
                        active={inspectorOpen}
                        onClick={() => {
                          setInspectorOpen((v) => !v)
                          setMenuOpen(false)
                        }}
                      />
                      {selectedNode && (
                        <MenuItem
                          icon={Trash2}
                          label="Delete selected device"
                          onClick={() => {
                            handleDeleteSelected()
                            setMenuOpen(false)
                          }}
                        />
                      )}
                      <div className="my-1 border-t border-[var(--glass-border)]" />
                    </>
                  )}
                  <MenuItem
                    icon={GraduationCap}
                    label="Tutorial"
                    onClick={() => {
                      setShowTutorial(true)
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={Wrench}
                    label="Fix a network"
                    onClick={() => {
                      onOpenTickets()
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={Share2}
                    label="Share link"
                    onClick={() => {
                      onShare()
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={Hammer}
                    label="Guided build"
                    disabled={guidedActive}
                    onClick={() => {
                      handleStartBuild()
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={Radar}
                    label="Draw my network"
                    onClick={() => {
                      onOpenOwnNetwork()
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={Globe2}
                    label="Example networks"
                    onClick={() => {
                      setShowExamples(true)
                      setMenuOpen(false)
                    }}
                  />
                  <div className="my-1 border-t border-[var(--glass-border)]" />
                  <MenuItem
                    icon={ShieldCheck}
                    label="Validate"
                    active={showValidation}
                    onClick={() => {
                      handleSave()
                      setShowValidation((v) => !v)
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={TerminalSquare}
                    label="Device state"
                    active={showState}
                    onClick={() => {
                      handleSave()
                      setShowState((v) => !v)
                      setMenuOpen(false)
                    }}
                  />
                  <MenuItem
                    icon={History}
                    label="Versions"
                    active={showVersions}
                    onClick={() => {
                      handleSave()
                      setShowVersions((v) => !v)
                      setMenuOpen(false)
                    }}
                  />
                  <div className="my-1 border-t border-[var(--glass-border)]" />
                  <MenuItem
                    icon={Download}
                    label="Export configs"
                    onClick={async () => {
                      setMenuOpen(false)
                      if (!topology?.id) return
                      await handleSave()
                      const { data } = await networkApi.topologyConfig(topology.id)
                      const url = URL.createObjectURL(new Blob([data], { type: 'text/plain' }))
                      const a = document.createElement('a')
                      a.href = url
                      a.download = `${(topology.name ?? 'network').replace(/\s+/g, '-')}.cfg`
                      a.click()
                      URL.revokeObjectURL(url)
                    }}
                  />
                  <MenuItem
                    icon={RefreshCw}
                    label="Reset canvas"
                    danger
                    onClick={() => {
                      setMenuOpen(false)
                      handleReset()
                    }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
