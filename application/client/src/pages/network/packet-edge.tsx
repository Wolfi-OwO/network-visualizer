import { useCallback } from 'react'
import { X } from 'lucide-react'
import { getBezierPath, EdgeLabelRenderer, useInternalNode, Position } from '@xyflow/react'
import type { EdgeProps, InternalNode } from '@xyflow/react'
import { VOLTAGE_COLOR, formatWatts, usePower } from './power-context.tsx'

export type PacketEdgeState = 'idle' | 'dimmed' | 'path' | 'active' | 'done' | 'blocked'

export interface PacketEdgeData extends Record<string, unknown> {
  packetState?: PacketEdgeState
  edgeLabel?: string
  packetReversed?: boolean // dot travels target->source when true
  animDuration?: number // ms — must match the step interval
  animVersion?: number // increment to force-restart the dot animation
  // Link metadata (editable via the edge properties panel)
  bandwidth?: string
  latencyMs?: number
  linkStatus?: 'up' | 'down'
  /** A power line instead of a data link (realistic difficulty). */
  medium?: 'data' | 'power' | 'wireless'
  cable?: 'cat5e' | 'cat6' | 'cat6a' | 'cat7' | 'cat8' | 'fiber-multi' | 'fiber-single'
  lengthM?: number
}

const STATE_COLORS: Record<PacketEdgeState, string> = {
  idle: '#58a6ff',
  dimmed: '#272c28',
  path: '#3a413b',
  active: '#5ec27f',
  done: '#5ec27f',
  blocked: '#ef6b5f',
}

const STATE_WIDTH: Record<PacketEdgeState, number> = {
  idle: 2,
  dimmed: 1.5,
  path: 1.5,
  active: 3,
  done: 2.5,
  blocked: 3,
}

// "Floating" anchor: the point on `node`'s border facing `other`, so a link
// always leaves from the geometrically correct side (left/right/top/bottom)
// no matter which handle it was drawn from.
function floatingAnchor(
  node: InternalNode,
  other: InternalNode,
): { x: number; y: number; pos: Position } {
  const w = node.measured.width ?? 0
  const h = node.measured.height ?? 0
  const x = node.internals.positionAbsolute.x
  const y = node.internals.positionAbsolute.y
  const cx = x + w / 2
  const cy = y + h / 2
  const ocx = other.internals.positionAbsolute.x + (other.measured.width ?? 0) / 2
  const ocy = other.internals.positionAbsolute.y + (other.measured.height ?? 0) / 2
  const dx = ocx - cx
  const dy = ocy - cy
  // Pick the side whose direction dominates, normalized by the node's aspect
  // ratio so wide nodes don't over-prefer their left/right sides.
  if (Math.abs(dx) * h >= Math.abs(dy) * w) {
    return dx >= 0 ? { x: x + w, y: cy, pos: Position.Right } : { x, y: cy, pos: Position.Left }
  }
  return dy >= 0 ? { x: cx, y: y + h, pos: Position.Bottom } : { x: cx, y, pos: Position.Top }
}

export function PacketEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps) {
  const d = data as PacketEdgeData
  const state: PacketEdgeState = d?.packetState ?? 'idle'
  const isReversed = d?.packetReversed ?? false
  const dur = `${(d?.animDuration ?? 700) / 1000}s`
  const animVersion = d?.animVersion ?? 0

  // Anchor both ends to the sides that actually face each other (fall back to
  // the handle coordinates until the nodes have been measured).
  const sourceNode = useInternalNode(source)
  const targetNode = useInternalNode(target)
  let sx = sourceX,
    sy = sourceY,
    sp = sourcePosition
  let tx = targetX,
    ty = targetY,
    tp = targetPosition
  if (sourceNode?.measured.width && targetNode?.measured.width) {
    const s = floatingAnchor(sourceNode, targetNode)
    const t = floatingAnchor(targetNode, sourceNode)
    sx = s.x
    sy = s.y
    sp = s.pos
    tx = t.x
    ty = t.y
    tp = t.pos
  }

  // Visual path always source->target
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX: sx,
    sourceY: sy,
    sourcePosition: sp,
    targetX: tx,
    targetY: ty,
    targetPosition: tp,
  })

  // Forward (source->target) and reversed motion paths — dots pick one by direction
  const [fwdPath] = getBezierPath({
    sourceX: sx,
    sourceY: sy,
    sourcePosition: sp,
    targetX: tx,
    targetY: ty,
    targetPosition: tp,
  })
  const [revPath] = getBezierPath({
    sourceX: tx,
    sourceY: ty,
    sourcePosition: tp,
    targetX: sx,
    targetY: sy,
    targetPosition: sp,
  })
  const fwdId = `${id}-mf`
  const revId = `${id}-mr`
  const motionPathId = isReversed ? revId : fwdId

  const pathId = `${id}-p`

  const edgePower = usePower()?.edges[id]
  const isPowerLine = d?.medium === 'power'
  const isWireless = d?.medium === 'wireless'
  const isDown = d?.linkStatus === 'down'
  // A power line is coloured by its voltage and goes grey when nothing flows through it.
  const powerStroke = edgePower?.voltage ? VOLTAGE_COLOR[edgePower.voltage] : '#4b5563'
  // A wireless link is the radio path from an access point: thin and dotted, never a cable.
  const stroke = isDown
    ? '#ef6b5f'
    : isPowerLine
      ? powerStroke
      : isWireless && state === 'idle'
        ? '#4cc3b5'
        : STATE_COLORS[state]
  const strokeWidth = isPowerLine ? 2.5 : isWireless && state === 'idle' ? 1.5 : STATE_WIDTH[state]
  const dashed =
    isDown ||
    (isWireless && state === 'idle') ||
    state === 'active' ||
    state === 'blocked' ||
    (isPowerLine && !edgePower)

  // Start the motion exactly when the element mounts, not relative to the SVG
  // document timeline (which would make a freshly-added dot appear already
  // finished — frozen at the destination — when the page has been open a while).
  const beginMotion = useCallback((el: SVGAnimateMotionElement | null) => {
    // Don't (re)start a dot while the analyzer has frozen the world — it must
    // stay exactly where it is, not jump back to the start of the edge.
    if (el && !(window as unknown as { __netvizFrozen?: boolean }).__netvizFrozen) {
      try {
        el.beginElement()
      } catch {
        /* not yet attached */
      }
    }
  }, [])

  return (
    <>
      {/* Hidden motion paths (both directions) — dots follow these */}
      <path id={fwdId} d={fwdPath} fill="none" stroke="none" />
      <path id={revId} d={revPath} fill="none" stroke="none" />

      {/* Visible edge */}
      <path
        id={pathId}
        d={edgePath}
        fill="none"
        className="react-flow__edge-path"
        strokeWidth={strokeWidth}
        stroke={stroke}
        strokeDasharray={dashed ? '8 4' : undefined}
        opacity={isDown ? 0.5 : state === 'dimmed' ? 0.3 : 1}
        style={{ transition: 'stroke 0.3s, stroke-width 0.3s, opacity 0.3s' }}
        markerEnd={markerEnd}
      />
      {/* Wider transparent hit area */}
      <path
        d={edgePath}
        fill="none"
        strokeWidth={20}
        stroke="transparent"
        className="react-flow__edge-interaction"
      />

      {/* ── Traveling packet dot ───────────────────────────────── */}
      {state === 'active' && (
        // key=animVersion forces a clean remount (and animation restart) after resume
        <circle
          key={`dot-${animVersion}`}
          r={5}
          fill="#5ec27f"
          stroke="#0f1110"
          strokeWidth={1.5}
          style={{ filter: 'drop-shadow(0 0 7px #5ec27f) drop-shadow(0 0 14px #5ec27f66)' }}
        >
          <animateMotion
            ref={beginMotion}
            dur={dur}
            begin="indefinite"
            repeatCount="1"
            fill="freeze"
            rotate="auto"
          >
            <mpath href={`#${motionPathId}`} />
          </animateMotion>
        </circle>
      )}

      {state === 'blocked' && (
        <>
          <circle
            key={`bdot-${animVersion}`}
            r={5}
            fill="#ef6b5f"
            stroke="#0f1110"
            strokeWidth={1.5}
            style={{ filter: 'drop-shadow(0 0 7px #ef6b5f)' }}
          >
            <animateMotion
              ref={beginMotion}
              dur={dur}
              begin="indefinite"
              repeatCount="1"
              fill="freeze"
              rotate="auto"
            >
              <mpath href={`#${motionPathId}`} />
            </animateMotion>
          </circle>
          {/* The X rides just above the blocked dot. animateMotion drives the <g>,
              so the nested icon travels with it. */}
          <g key={`bicon-${animVersion}`} style={{ filter: 'drop-shadow(0 0 3px #ef6b5f)' }}>
            <animateMotion
              ref={beginMotion}
              dur={dur}
              begin="indefinite"
              repeatCount="1"
              fill="freeze"
              rotate="auto"
            >
              <mpath href={`#${motionPathId}`} />
            </animateMotion>
            <X x={-5} y={-13} size={10} color="#ef6b5f" strokeWidth={3} />
          </g>
        </>
      )}

      {/* Small dot frozen at end of completed edges */}
      {state === 'done' && (
        <circle
          r={3.5}
          fill="#5ec27f"
          stroke="#0f1110"
          strokeWidth={1}
          style={{ filter: 'drop-shadow(0 0 4px #5ec27f)' }}
        >
          <animateMotion dur="0.001s" repeatCount="1" fill="freeze" begin="0s">
            <mpath href={`#${motionPathId}`} />
          </animateMotion>
        </circle>
      )}

      {/* Concurrent live/DHCP packets are rendered by the rAF PacketFlightLayer */}

      {/* Power flow: a dash train that runs along the line, quicker the more it carries */}
      {isPowerLine && edgePower && edgePower.flowW > 0 && (
        <path
          d={edgePath}
          fill="none"
          stroke="#fff8"
          strokeWidth={1.5}
          strokeDasharray="2 10"
          strokeLinecap="round"
          className="nv-power-flow"
          style={{
            animationDuration: `${Math.max(0.4, 2.4 - Math.log10(edgePower.flowW + 1) * 0.5)}s`,
          }}
        />
      )}
      {isPowerLine && edgePower && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%,-50%) translate(${labelX}px,${labelY}px)`,
              fontSize: 10,
              color: stroke,
              pointerEvents: 'none',
              background: '#151816cc',
              padding: '1px 4px',
              borderRadius: 3,
            }}
            className="nodrag nopan font-mono"
          >
            {formatWatts(edgePower.flowW)}
            {edgePower.lossW >= 1 ? ` · −${formatWatts(edgePower.lossW)}` : ''}
          </div>
        </EdgeLabelRenderer>
      )}

      {/* Label */}
      {d?.edgeLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%,-50%) translate(${labelX}px,${labelY}px)`,
              fontSize: 10,
              color: '#a29f94',
              pointerEvents: 'none',
              background: '#151816cc',
              padding: '1px 4px',
              borderRadius: 3,
            }}
            className="nodrag nopan"
          >
            {d.edgeLabel as string}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export const edgeTypes = { packet: PacketEdge }
