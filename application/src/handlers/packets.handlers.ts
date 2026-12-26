import { Request, Response } from 'express';
import * as sim from '../services/packet-simulator.js';
import { watchPackets } from '../services/packet-stream.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { withLinks, packetLinks, packetsCollectionLinks } from '../lib/hateoas.js';

// GET /api/packets — captured packets (collection).
export function listPackets(req: Request, res: Response): void {
  const since = req.query.since ? parseInt(req.query.since as string) : undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string) : 200;
  const packets = sim.getPackets(since, limit);
  const items = packets.map((p) => withLinks(p, packetLinks(p.id)));
  res.json({ _links: packetsCollectionLinks(), count: items.length, items });
}

// GET /api/packets/:id — single captured packet.
export function getPacketById(req: Request, res: Response): void {
  const id = parseInt(req.params.id);
  if (Number.isNaN(id)) throw new BadRequestError('id must be a number');
  const packet = sim.getPacketById(id);
  if (!packet) throw new NotFoundError('Packet not found');
  res.json(withLinks(packet, packetLinks(id)));
}

// GET /api/packets/stream — live packet feed (Server-Sent Events).
export function streamPackets(req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  // Tells nginx-style proxies not to hold the stream back; Caddy flushes on its own once there are bytes to send.
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  // Until the first packet exists the stream used to send nothing at all, so a browser behind the proxy never saw
  // the connection open. A comment line is ignored by EventSource but gets the response moving, and the
  // heartbeat keeps an idle stream from being closed by something along the way.
  res.write('retry: 2000\n: connected\n\n');
  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);

  const stop = watchPackets(res, req.query.summary === '1');

  req.on('close', () => {
    stop();
    clearInterval(heartbeat);
  });
}

// DELETE /api/packets — clear all captured packets.
export function clearPackets(_req: Request, res: Response): void {
  sim.clearPackets();
  res.status(204).end();
}
