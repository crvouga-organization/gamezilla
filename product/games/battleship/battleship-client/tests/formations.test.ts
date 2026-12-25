import { expect, test } from 'bun:test';
import { reflectFleet } from '@libs/battleship-client-ts/battleship-formations';
import { acceptFleet } from '@libs/battleship-shared-ts/battleship-fleet';

const fleet =
  'fleet:carrier@a1h;battleship@a3v;cruiser@c3v;submarine@e3v;destroyer@g3v';
test('reflection keeps every hull in bounds and preserves spacing', () => {
  for (const axis of ['horizontal', 'vertical'] as const) {
    const reflected = reflectFleet(fleet, axis);
    expect(acceptFleet(reflected, 'bs:3:notouch:')).toBe(reflected);
    expect(reflectFleet(reflected, axis)).toBe(fleet);
  }
  expect(reflectFleet('fleet:carrier@a1h', 'horizontal')).toBe(
    'fleet:carrier@f1h'
  );
  expect(reflectFleet('fleet:destroyer@j9v', 'vertical')).toBe(
    'fleet:destroyer@j1v'
  );
});
