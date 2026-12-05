/// <reference types="mocha" />
import { assert } from './common.ts';
import { dhcpServersReachable } from '../../client/src/pages/network/dhcp-domain.ts';

// A DHCP Discover is a broadcast: it stays in the host's Layer-2 segment and stops at a router, L3 switch or firewall.
type N = { id: string; type: string; relay: boolean; isServer: boolean };
const node = (id: string, type: string, extra: Partial<N> = {}): N => ({
  id,
  type,
  relay: false,
  isServer: false,
  ...extra,
});
const link = (source: string, target: string) => ({ source, target });

describe('client/dhcp-domain', () => {
  it('finds a server behind the same switch', () => {
    const nodes = [
      node('pc', 'pc'),
      node('sw', 'switch'),
      node('dhcp', 'dhcp', { isServer: true }),
    ];
    const r = dhcpServersReachable('pc', nodes, [link('pc', 'sw'), link('sw', 'dhcp')]);
    assert.deepEqual(r.servers, ['dhcp']);
    assert.equal(r.viaRelay, false);
  });

  it('does not cross one router: the broadcast ends there', () => {
    const nodes = [
      node('pc', 'pc'),
      node('sw', 'switch'),
      node('r1', 'router'),
      node('dhcp', 'dhcp', { isServer: true }),
    ];
    const r = dhcpServersReachable('pc', nodes, [
      link('pc', 'sw'),
      link('sw', 'r1'),
      link('r1', 'dhcp'),
    ]);
    assert.deepEqual(r.servers, []);
  });

  it('does not cross two routers or a firewall either', () => {
    const nodes = [
      node('pc', 'pc'),
      node('r1', 'router'),
      node('fw', 'firewall'),
      node('r2', 'router'),
      node('dhcp', 'dhcp', { isServer: true }),
    ];
    const edges = [link('pc', 'r1'), link('r1', 'fw'), link('fw', 'r2'), link('r2', 'dhcp')];
    assert.deepEqual(dhcpServersReachable('pc', nodes, edges).servers, []);
  });

  it('crosses routers once the first router in the segment relays', () => {
    const nodes = [
      node('pc', 'pc'),
      node('r1', 'router', { relay: true }),
      node('r2', 'router'),
      node('dhcp', 'dhcp', { isServer: true }),
    ];
    const r = dhcpServersReachable('pc', nodes, [
      link('pc', 'r1'),
      link('r1', 'r2'),
      link('r2', 'dhcp'),
    ]);
    assert.deepEqual(r.servers, ['dhcp']);
    assert.equal(r.viaRelay, true);
  });

  it('ignores a relay that is not the first device out of the segment', () => {
    const nodes = [
      node('pc', 'pc'),
      node('r1', 'router'),
      node('r2', 'router', { relay: true }),
      node('dhcp', 'dhcp', { isServer: true }),
    ];
    const edges = [link('pc', 'r1'), link('r1', 'r2'), link('r2', 'dhcp')];
    assert.deepEqual(dhcpServersReachable('pc', nodes, edges).servers, []);
  });

  it('prefers a server in its own segment over one reached by relay', () => {
    const nodes = [
      node('pc', 'pc'),
      node('sw', 'switch'),
      node('local', 'dhcp', { isServer: true }),
      node('r1', 'router', { relay: true }),
      node('far', 'dhcp', { isServer: true }),
    ];
    const edges = [link('pc', 'sw'), link('sw', 'local'), link('sw', 'r1'), link('r1', 'far')];
    const r = dhcpServersReachable('pc', nodes, edges);
    assert.equal(r.servers[0], 'local');
    assert.equal(r.viaRelay, false);
  });

  it('lets a router that runs its own DHCP scope serve the hosts behind it, and names it their gateway', () => {
    const nodes = [
      node('pc', 'pc'),
      node('sw', 'switch'),
      node('home', 'router', { isServer: true }),
      node('isp', 'router'),
    ];
    const r = dhcpServersReachable('pc', nodes, [
      link('pc', 'sw'),
      link('sw', 'home'),
      link('home', 'isp'),
    ]);
    assert.deepEqual(r.servers, ['home']);
    assert.deepEqual(r.gateways, ['home']);
    assert.equal(r.viaRelay, false);
  });

  it('keeps every router with its own scope to its own side: two routers, two scopes', () => {
    const nodes = [
      node('a', 'pc'),
      node('r1', 'router', { isServer: true }),
      node('r2', 'router', { isServer: true }),
      node('b', 'pc'),
    ];
    const edges = [link('a', 'r1'), link('r1', 'r2'), link('r2', 'b')];
    assert.deepEqual(dhcpServersReachable('a', nodes, edges).servers, ['r1']);
    assert.deepEqual(dhcpServersReachable('b', nodes, edges).servers, ['r2']);
  });
});
