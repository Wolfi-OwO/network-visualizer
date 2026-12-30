// The classic libpcap file format, which Wireshark and tcpdump open: a 24-byte header, then each frame behind
// a 16-byte record header. Link type 1 is Ethernet.

export interface Frame {
  bytes: number[]
  /** Milliseconds since the epoch. */
  time: number
}

export function pcapBytes(frames: Frame[]): Uint8Array<ArrayBuffer> {
  const size = 24 + frames.reduce((sum, f) => sum + 16 + f.bytes.length, 0)
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0xa1b2c3d4, true)
  view.setUint16(4, 2, true)
  view.setUint16(6, 4, true)
  view.setUint32(16, 262144, true) // snapshot length
  view.setUint32(20, 1, true)
  let at = 24
  for (const { bytes, time } of frames) {
    view.setUint32(at, Math.floor(time / 1000), true)
    view.setUint32(at + 4, Math.floor((time % 1000) * 1000), true)
    view.setUint32(at + 8, bytes.length, true)
    view.setUint32(at + 12, bytes.length, true)
    out.set(bytes, at + 16)
    at += 16 + bytes.length
  }
  return out
}

export function downloadFile(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Revoking at once can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadPcap = (name: string, frames: Frame[]) =>
  downloadFile(name, pcapBytes(frames), 'application/vnd.tcpdump.pcap')
