import { useRef, useState } from 'react'
import type { PacketInfo } from './packet-model.ts'
import type { AmbientProtocol, TrafficVolume } from './ambient-traffic.ts'

/**
 * Ambient "Live" traffic composition: which protocol families to generate and how much, so a noisy protocol (or the
 * whole simulation) can be turned down without an all-or-nothing Live toggle.
 */
export function useAmbientSettings() {
  const [trafficVolume, setTrafficVolume] = useState<TrafficVolume>('medium')
  const [enabledProtocols, setEnabledProtocols] = useState<Record<AmbientProtocol, boolean>>({
    dns: true,
    https: true,
    sql: true,
    smb: true,
    mqtt: true,
    arp: true,
    icmp: false,
  })
  const [trafficPanelOpen, setTrafficPanelOpen] = useState(false)
  const trafficVolumeRef = useRef(trafficVolume)
  trafficVolumeRef.current = trafficVolume
  return {
    trafficVolume,
    setTrafficVolume,
    enabledProtocols,
    setEnabledProtocols,
    trafficPanelOpen,
    setTrafficPanelOpen,
    trafficVolumeRef,
  }
}

/** Packet analyzer (Wireshark-style): freeze + capture. */
export function useAnalyzerState() {
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [frozen, setFrozen] = useState(false)
  const [capturedPackets, setCapturedPackets] = useState<PacketInfo[]>([])
  const [selectedCaptureId, setSelectedCaptureId] = useState<string | null>(null)
  const frozenRef = useRef(false)
  frozenRef.current = frozen
  return {
    inspectorOpen,
    setInspectorOpen,
    frozen,
    setFrozen,
    capturedPackets,
    setCapturedPackets,
    selectedCaptureId,
    setSelectedCaptureId,
    frozenRef,
  }
}
