import { v4 as uuidv4 } from 'uuid';
import { TopologyModel } from './models/topology.model.js';
import { buildExample } from './example-networks.js';
import { logger } from '../lib/logger.js';
import type { NetworkTopology } from '../types/index.js';

/** The network every new workspace starts with: a company, three homes, two providers and the power grid. */
export function buildDemoTopology(): NetworkTopology {
  const start = buildExample('start') as NetworkTopology;
  return { ...start, id: uuidv4() };
}

/** Inserts the demo topology if the database has no default topology yet. */
export async function fillDemoData(): Promise<void> {
  const existing = await TopologyModel.countDocuments({ ownerId: 'local', isDefault: true });
  if (existing > 0) {
    logger.info('DB - demo data already present, skipping seed');
    return;
  }
  await TopologyModel.create({ ...buildDemoTopology(), ownerId: 'local', isDefault: true });
  logger.info('DB - demo data inserted (The neighbourhood)');
}
