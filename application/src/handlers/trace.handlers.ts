import { Request, Response } from 'express';
import { tracePacket, type SendPacketRequest } from '../services/packet-sender-service.js';
import { getTopology, getOrCreateDefault } from '../db/network-service.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { withLinks, type Links } from '../lib/hateoas.js';
import { canReturn, ownerOf } from '../middlewares/auth.js';

// POST /api/networks/:id/traces — create a packet trace through a topology.
// :id may be a topology id or the well-known alias "default".
export async function createTrace(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const body = req.body as SendPacketRequest;

  if (!body.srcNodeId || !body.dstNodeId || !body.protocol) {
    throw new BadRequestError('srcNodeId, dstNodeId, and protocol are required');
  }

  const owner = ownerOf(req);
  const topology =
    id === 'default' ? await getOrCreateDefault(owner, { persist: canReturn(req) }) : await getTopology(id, owner);
  if (!topology) throw new NotFoundError('Topology not found');

  // The power state is derived on the client from the grid the user drew, so the stored topology only knows
  // the manual switches. Without this a device behind a tripped breaker would still answer.
  const off = new Set(Array.isArray(body.unpoweredNodeIds) ? body.unpoweredNodeIds : []);
  const effective = off.size
    ? {
        ...topology,
        nodes: topology.nodes.map((n) =>
          off.has(n.id) ? { ...n, config: { ...n.config, powered: false } } : n,
        ),
      }
    : topology;
  const result = tracePacket(effective, body);
  const links: Links = {
    self: { href: `/api/networks/${topology.id}/traces` },
    topology: { href: `/api/networks/${topology.id}` },
  };
  res.status(201).json(withLinks(result as object, links));
}
