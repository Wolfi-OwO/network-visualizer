// Two kinds of link. A stored one (`#s=<id>`) is short and fetched from the server. A self-contained one
// (`#share=`) carries the gzipped network in the URL fragment, which is never sent to a server.

import type { NetworkEdge, NetworkNode } from '../types/index.ts'

export interface SharedNetwork {
  name: string
  difficulty: 'standard' | 'realistic'
  nodes: NetworkNode[]
  edges: NetworkEdge[]
}

export const SHARE_PREFIX = '#share='
export const STORED_PREFIX = '#s='
export const isShareHash = (hash: string) => hash.startsWith(SHARE_PREFIX) || hash.startsWith(STORED_PREFIX)
export const storedUrl = (id: string) => `${location.origin}/network${STORED_PREFIX}${id}`
/** A link is untrusted input: stop unpacking long before it could exhaust the tab. */
const MAX_BYTES = 2_000_000
const MAX_ITEMS = 500

const toBase64Url = (bytes: Uint8Array) => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export async function shareUrl(network: SharedNetwork): Promise<string> {
  const stream = new Blob([JSON.stringify({ v: 1, ...network })]).stream().pipeThrough(new CompressionStream('gzip'))
  const packed = new Uint8Array(await new Response(stream).arrayBuffer())
  return `${location.origin}/network${SHARE_PREFIX}${toBase64Url(packed)}`
}

async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.length
    if (size > MAX_BYTES) {
      await reader.cancel()
      throw new Error('too large')
    }
    text += decoder.decode(value, { stream: true })
  }
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A link's content is somebody else's input, whether it came from the URL or from the server. */
export function checkShared(data: unknown, knownType: (type: string) => boolean): SharedNetwork {
  if (!record(data) || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw new Error('not a network')
  if (data.nodes.length > MAX_ITEMS || data.edges.length > MAX_ITEMS * 2) throw new Error('too large')
  const nodeOk = (n: unknown) =>
    record(n) && typeof n.id === 'string' && typeof n.label === 'string' && typeof n.type === 'string' && knownType(n.type) &&
    record(n.config) && record(n.position) && Number.isFinite(n.position.x) && Number.isFinite(n.position.y)
  const edgeOk = (e: unknown) =>
    record(e) && typeof e.id === 'string' && typeof e.source === 'string' && typeof e.target === 'string' && record(e.config)
  if (!data.nodes.every(nodeOk) || !data.edges.every(edgeOk)) throw new Error('not a network')
  return {
    name: typeof data.name === 'string' ? data.name.slice(0, 80) : 'Shared network',
    difficulty: data.difficulty === 'realistic' ? 'realistic' : 'standard',
    nodes: data.nodes as NetworkNode[],
    edges: data.edges as NetworkEdge[],
  }
}

export async function readShare(hash: string, knownType: (type: string) => boolean): Promise<SharedNetwork> {
  const data: unknown = JSON.parse(await unpack(fromBase64Url(hash.slice(SHARE_PREFIX.length))))
  if (!record(data) || data.v !== 1) throw new Error('not a network')
  return checkShared(data, knownType)
}
