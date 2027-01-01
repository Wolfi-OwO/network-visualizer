// Stand-in doors for the tests: the real ones are the answers and stay outside this public repo.
import type { Door } from '../../src/services/advent-service.js';
import { cableDown, ping } from '../../src/db/tickets/kit.js';

export const ADVENT_DOORS: Door[] = Array.from({ length: 24 }, (_, i) => ({
  day: i + 1,
  key: `advent-2027-${String(i + 1).padStart(2, '0')}`,
  name: `Sample door ${i + 1}`,
  level: 'Easy' as const,
  story: 'A cable came loose.',
  goals: [ping('The PC pings the server', 'pc', 'server')],
  faults: [cableDown('sw', 'server')],
  build: (s) => {
    s.host('pc', 'pc', 'PC', 0, 0, { ip: '10.24.0.10', prefix: 24, gw: '10.24.0.1' });
    s.add('sw', 'switch', 'Switch', 300, 0, {});
    s.host('server', 'server', 'Server', 600, 0, { ip: '10.24.0.20', prefix: 24, gw: '10.24.0.1' });
    s.link('pc', 'sw');
    s.link('sw', 'server');
  },
}));
