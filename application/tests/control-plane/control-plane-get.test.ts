/// <reference types="mocha" />
import { app, request, assert } from './common.ts';

describe('control-plane: GET', () => {
  it('switch returns a MAC table + STP', async () => {
    const res = await request(app).get('/api/networks/default/nodes/co-sw-users/control-plane');
    assert.equal(res.status, 200);
    assert.equal(res.body.type, 'switch');
    assert.ok(Array.isArray(res.body.macTable));
    assert.ok(res.body.macTable.length >= 1);
    assert.ok(res.body.stp);
    assert.ok(res.body._links.self);
  });

  it('firewall returns ACL hits + OSPF', async () => {
    const res = await request(app).get('/api/networks/default/nodes/co-fw/control-plane');
    assert.equal(res.status, 200);
    assert.ok(res.body.acl.length >= 1);
    assert.equal(typeof res.body.acl[0].hits, 'number');
    assert.ok(Array.isArray(res.body.ospfNeighbors));
  });

  // The edge router holds the public address and translates the company's private ones; the firewall behind it
  // only has private interfaces, so NAT belongs on the router.
  it('edge router returns a NAT table', async () => {
    const res = await request(app).get('/api/networks/default/nodes/co-router/control-plane');
    assert.equal(res.status, 200);
    assert.ok(res.body.nat.length >= 1);
  });

  it('host returns an ARP table', async () => {
    const res = await request(app).get('/api/networks/default/nodes/co-pc1/control-plane');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.arp));
  });

  it('unknown node -> 404', async () => {
    assert.equal(
      (await request(app).get('/api/networks/default/nodes/nope/control-plane')).status,
      404,
    );
  });
});
