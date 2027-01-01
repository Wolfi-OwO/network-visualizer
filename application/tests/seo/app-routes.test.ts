/// <reference types="mocha" />
import { readFileSync } from 'node:fs';
import { assert } from '../common.ts';
import { APP_ROUTES } from '../../src/seo/pages.ts';

// The server answers a URL with 404 unless it is in APP_ROUTES, so a route added to the client router and forgotten
// there would ship as a page that works in the browser but tells crawlers it does not exist.
describe('seo: APP_ROUTES', () => {
  it('lists exactly the paths client/src/router.tsx declares', () => {
    const source = readFileSync('client/src/router.tsx', 'utf8');
    const declared = new Set<string>();
    for (const m of source.matchAll(/path: '([^']+)'|(?:legalRoute|lazyPage)\('([^']+)'/g)) {
      const p = (m[1] ?? m[2])!;
      if (p === '*') continue;
      declared.add(p.startsWith('/') ? p : `/${p}`);
    }
    declared.add('/'); // the index route of the main layout
    assert.deepEqual([...declared].sort(), [...APP_ROUTES].sort());
  });
});
