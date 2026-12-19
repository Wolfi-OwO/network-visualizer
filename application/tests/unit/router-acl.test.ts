/// <reference types="mocha" />
import { assert } from './common.ts';
import { tracePacket } from '../../src/services/packet-sender-service.js';
import type { FirewallRule, NetworkTopology } from '../../src/types/index.js';

// Issue #141: rules added to a router were stored but never evaluated, so a deny rule changed nothing.
const iface = (name: string, ip: string) => ({
  name,
  ipAddress: ip,
  subnetMask: '255.255.255.0',
  macAddress: 'aa:aa:aa:aa:aa:aa',
  status: 'up' as const,
});

const rule = (over: Partial<FirewallRule>): FirewallRule => ({
  id: 'r',
  priority: 1,
  action: 'deny',
  protocol: 'any',
  srcIp: 'any',
  srcPort: 'any',
  dstIp: 'any',
  dstPort: 'any',
  direction: 'both',
  description: 'block',
  enabled: true,
  ...over,
});

const lan = (rules: FirewallRule[]): NetworkTopology => {
  const now = Date.now();
  const edge = (id: string, source: string, target: string) => ({
    id,
    source,
    target,
    config: { status: 'up' as const },
  });
  return {
    id: 't',
    name: 't',
    nodes: [
      {
        id: 'a',
        type: 'pc',
        label: 'A',
        position: { x: 0, y: 0 },
        config: { interfaces: [iface('e0', '10.0.0.10')] },
      },
      {
        id: 'b',
        type: 'pc',
        label: 'B',
        position: { x: 0, y: 1 },
        config: { interfaces: [iface('e0', '10.0.0.20')] },
      },
      {
        id: 'c',
        type: 'pc',
        label: 'C',
        position: { x: 0, y: 2 },
        config: { interfaces: [iface('e0', '10.0.0.30')] },
      },
      {
        id: 'r',
        type: 'router',
        label: 'R',
        position: { x: 1, y: 1 },
        config: { interfaces: [iface('g0', '10.0.0.1')], firewallRules: rules },
      },
    ],
    edges: [edge('e1', 'a', 'r'), edge('e2', 'b', 'r'), edge('e3', 'c', 'r')],
    createdAt: now,
    updatedAt: now,
  } as NetworkTopology;
};

describe('router ACL rules', () => {
  it('blocks traffic that matches a deny rule on a router', () => {
    const t = lan([rule({ srcIp: '10.0.0.10', dstIp: '10.0.0.20' })]);
    const r = tracePacket(t, { srcNodeId: 'a', dstNodeId: 'b', protocol: 'tcp', dstPort: 80 });
    assert.equal(r.blocked, true);
    assert.equal(r.blockedAt, 'R');
  });

  it('keeps forwarding everything the rules do not match (no implicit deny on a router)', () => {
    const t = lan([rule({ srcIp: '10.0.0.10', dstIp: '10.0.0.20' })]);
    const r = tracePacket(t, { srcNodeId: 'c', dstNodeId: 'b', protocol: 'tcp', dstPort: 80 });
    assert.equal(r.blocked, false);
  });

  it('ignores a disabled rule and lets an earlier allow win', () => {
    const disabled = lan([rule({ srcIp: '10.0.0.10', dstIp: '10.0.0.20', enabled: false })]);
    assert.equal(
      tracePacket(disabled, { srcNodeId: 'a', dstNodeId: 'b', protocol: 'tcp', dstPort: 80 })
        .blocked,
      false,
    );
    const allowFirst = lan([
      rule({
        id: 'allow',
        priority: 1,
        action: 'allow',
        protocol: 'tcp',
        dstPort: '80',
        srcIp: '10.0.0.10',
        dstIp: '10.0.0.20',
      }),
      rule({ id: 'deny', priority: 2, srcIp: '10.0.0.10', dstIp: '10.0.0.20' }),
    ]);
    assert.equal(
      tracePacket(allowFirst, { srcNodeId: 'a', dstNodeId: 'b', protocol: 'tcp', dstPort: 80 })
        .blocked,
      false,
    );
  });
});
