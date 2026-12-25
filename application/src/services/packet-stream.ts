import type { Response } from 'express';
import { getPackets } from './packet-simulator.js';

// One timer for every viewer. Each used to run its own and serialise the same packets again, so the cost grew with
// the number of open pages. Viewers who are level with each other now share one serialised frame.
interface Viewer {
  res: Response;
  lastId: number;
  /** Counts only: the dashboard draws a rate and needs none of the headers or bytes. */
  summary: boolean;
}

// A viewer this far behind is on a link slower than the capture; frames are dropped rather than buffered for them.
const MAX_BUFFERED_BYTES = 1_000_000;

const viewers = new Set<Viewer>();
let timer: ReturnType<typeof setInterval> | null = null;

function broadcast(): void {
  const frames = new Map<string, { data: string; lastId: number } | null>();
  for (const viewer of viewers) {
    if (viewer.res.writableLength > MAX_BUFFERED_BYTES) continue;
    const key = `${viewer.lastId}:${viewer.summary}`;
    let frame = frames.get(key);
    if (frame === undefined) {
      const packets = getPackets(viewer.lastId, 50);
      frame = packets.length
        ? {
            data: `data: ${JSON.stringify(viewer.summary ? packets.map((p) => ({ id: p.id })) : packets)}\n\n`,
            lastId: packets[packets.length - 1].id,
          }
        : null;
      frames.set(key, frame);
    }
    if (!frame) continue;
    viewer.lastId = frame.lastId;
    viewer.res.write(frame.data);
  }
}

/** Send new packets to this response until the returned function is called. */
export function watchPackets(res: Response, summary: boolean): () => void {
  const viewer = { res, lastId: 0, summary };
  viewers.add(viewer);
  timer ??= setInterval(broadcast, 300);
  return () => {
    viewers.delete(viewer);
    if (viewers.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
