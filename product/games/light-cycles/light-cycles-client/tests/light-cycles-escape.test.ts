import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { lightCyclesEscape } from '@product/light-cycles-client/light-cycles-escape';
import { createLightCyclesEscapeCapture } from '@product/light-cycles-client/light-cycles-escape-capture';
import { LIGHT_CYCLES_CONFIG } from '@product/light-cycles-shared/light-cycles-config';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';
import { retireLightCyclesRider } from '@product/light-cycles-shared/light-cycles-round';
import { race } from './light-cycles-escape-race';

test('a wall crash has two legal exits from the last confirmed cell', () => {
  const game = race(2, '1');
  const before = game.move(6, ['white', 'up']);
  const after = game.move(1);
  expect(game.read(after).phase).toBe('completed');
  expect(lightCyclesEscape('white', before, after, 3)).toEqual({
    round: 1,
    seat: 'white',
    from: { x: 9, y: 0, heading: 'up' },
    attempted: 'up',
    alternatives: [
      { heading: 'left', x: 8, y: 0, crash: null },
      { heading: 'right', x: 10, y: 0, crash: null },
    ],
  });
  expect(lightCyclesEscape('black', before, after, 3)).toBeNull();
  expect(lightCyclesEscape('red', before, after, 3)).toBeNull();
});

test('reconstructs a failed turn even though the crash restores the old heading', () => {
  const game = race(2);
  game.move(1, ['white', 'up']);
  game.move(1, ['white', 'left']);
  const before = game.move(1, ['white', 'down']);
  const committed = game.advance(1, ['white', 'right']);
  const after = game.advance(2);
  expect(game.read(after).riders[0]?.heading).toBe('down');
  expect(lightCyclesEscape('white', before, after, 3)).toMatchObject({
    attempted: 'right',
    alternatives: [
      { heading: 'down', x: 8, y: 7, crash: null },
      { heading: 'left', x: 7, y: 6, crash: null },
    ],
  });
  expect(lightCyclesEscape('white', committed, after, 2)).toBeNull();
});

test('a rival takes an apparently empty escape cell on the very same step', () => {
  const game = race(2);
  game.move(4);
  game.move(14, ['black', 'up']);
  const before = game.move(12, ['black', 'right']);
  const after = game.move(1);
  expect(lightCyclesEscape('white', before, after, 3)?.alternatives).toEqual([
    { heading: 'up', x: 39, y: 5, crash: null },
    { heading: 'down', x: 39, y: 6, crash: 'contested' },
  ]);
});

test('identical wall crashes at a corner do not prove which direction was tried', () => {
  const game = race(2);
  game.move(6, ['white', 'up']);
  const before = game.move(9, ['white', 'left']);
  expect(lightCyclesEscape('white', before, game.move(1), 3)).toBeNull();
});

test('both riders in a head-on draw can test their own side lanes', () => {
  const game = race(2);
  game.move(10);
  game.move(1, ['white', 'down']);
  const before = game.move(6, ['black', 'up']);
  const after = game.move(1);
  expect(game.read(after).crashes.map((crash) => crash.cause)).toEqual([
    'contested',
    'contested',
  ]);
  for (const side of ['white', 'black'] as const) {
    const review = present(
      lightCyclesEscape(side, before, after, 3),
      'head-on'
    );
    expect(review.attempted).toBe(side === 'white' ? 'down' : 'up');
    expect(review.alternatives.map((turn) => turn.crash)).toEqual([null, null]);
  }
});

test.each([3, 4] as const)(
  'reviews an early crash with %i seats even as others ride and queue turns',
  (count) => {
    const game = race(count);
    const before = game.move(14);
    const after = game.move(1, ['white', 'down'], ['white', 'right']);
    const delayed = game.advance(1, ['black', 'up'], ['black', 'left']);
    expect(game.read(after).phase).toBe('running');
    expect(game.read(after).riders[0]?.turns).toEqual(['right']);
    expect(game.read(delayed).riders[1]?.turns).toEqual(['up', 'left']);
    const sides = count === 3 ? (['red'] as const) : (['red', 'blue'] as const);
    for (const side of sides) {
      const review = present(
        lightCyclesEscape(side, before, after, 3),
        'early crash'
      );
      expect(review.attempted).toBe(side === 'red' ? 'down' : 'up');
      expect(lightCyclesEscape(side, before, delayed, 4)).toEqual(review);
      expect(lightCyclesEscape(side, after, delayed, 1)).toBeNull();
    }
    const later = game.advance(2);
    expect(lightCyclesEscape('red', before, later, 6)).toBeNull();
  }
);

test('the actual bot turn can be replayed without choosing a new bot move', () => {
  const game = race(2);
  game.bots.add('black');
  const before = game.move(30);
  const after = game.move(1);
  expect(game.read(before).riders[1]?.heading).toBe('left');
  expect(game.read(after).riders[1]?.heading).not.toBe('left');
  expect(lightCyclesEscape('white', before, after, 3)?.attempted).toBe('right');
});

test('an alternative enters a portal and arrives beyond its paired exit', () => {
  const game = race(2, 'portals');
  game.move(8, ['white', 'down']);
  game.move(6, ['white', 'left']);
  game.move(2, ['white', 'up']);
  game.move(2, ['white', 'right']);
  const before = game.move(1, ['white', 'down']);
  expect(
    lightCyclesEscape('white', before, game.move(1), 3)?.alternatives
  ).toEqual([
    { heading: 'right', x: 34, y: 14, crash: null },
    { heading: 'left', x: 4, y: 13, crash: null },
  ]);
});

test.each(['gates', 'torus'])(
  'an escape can cross the arena edge with %s',
  (edges) => {
    const game = race(2, edges);
    game.move(4, ['white', 'down']);
    game.move(9, ['white', 'left']);
    game.move(1, ['white', 'down']);
    game.move(2, ['white', 'right']);
    game.move(1, ['white', 'down']);
    const before = game.move(2, ['white', 'left']);
    const after = game.move(1, ['white', 'up']);
    expect(
      lightCyclesEscape('white', before, after, 3)?.alternatives
    ).toContainEqual({ heading: 'left', x: 39, y: 12, crash: null });
  }
);

test('the oldest fading cell still blocks a rider before trails decay', () => {
  const game = race(2, 'finite');
  game.move(8);
  game.move(4, ['white', 'down']);
  game.move(8, ['white', 'left']);
  const before = game.move(3, ['white', 'up']);
  const after = game.move(1);
  expect(game.read(before).tails?.[0]).toHaveLength(24);
  expect(game.read(before).tails?.[1]?.[0]).not.toBe(
    game.read(after).tails?.[1]?.[0]
  );
  expect(game.read(after).crashes[0]?.cause).toBe('trail');
  expect(lightCyclesEscape('white', before, after, 3)?.attempted).toBe('up');
});

test('the storm can close on the very tick of a crash', () => {
  const game = race(2, 'storm');
  game.move(14);
  const before = game.move(5, ['white', 'up']);
  const after = game.move(1);
  expect(game.read(before).storm).toBeUndefined();
  expect(game.read(after).storm).toBe(1);
  expect(lightCyclesEscape('white', before, after, 3)?.alternatives).toEqual([
    { heading: 'left', x: 22, y: 1, crash: null },
    { heading: 'right', x: 24, y: 1, crash: null },
  ]);
});

test('a speed pad can lead into a trail on the second cell of a turn', () => {
  const game = race(2, 'speedway');
  game.move(8);
  game.move(4, ['white', 'up']);
  game.move(4, ['white', 'left']);
  game.move(2, ['white', 'down']);
  game.move(2, ['white', 'right']);
  const before = game.move(1, ['white', 'up']);
  expect(
    lightCyclesEscape('white', before, game.move(1), 3)?.alternatives
  ).toEqual([
    { heading: 'left', x: 14, y: 3, crash: null },
    { heading: 'right', x: 16, y: 3, crash: 'trail' },
  ]);
});

test('an escape preserves a boost, a braking rival and a second-cell crash', () => {
  const game = race(2, 'powers-standard');
  const before = game.move(5, ['white', 'up']);
  const after = game.move(
    1,
    ['white', 'up', 'boost'],
    ['black', 'left', 'brake']
  );
  expect(game.read(after).crashes[0]?.y).toBe(0);
  expect(game.read(after).riders[1]?.x).toBe(game.read(before).riders[1]?.x);
  expect(lightCyclesEscape('white', before, after, 3)?.alternatives).toEqual([
    { heading: 'left', x: 7, y: 1, crash: null },
    { heading: 'right', x: 11, y: 1, crash: null },
  ]);
});

test('a phase pickup jumps a trail even when that jump would hit a wall', () => {
  const game = race(2, 'powers-standard');
  game.move(5);
  game.move(6, ['white', 'up']);
  game.move(2, ['white', 'left']);
  game.move(1, ['white', 'down']);
  const before = game.move(1, ['white', 'right']);
  const after = game.move(1, ['white', 'up']);
  expect(game.read(before).riders[0]?.drive?.power).toBe('phase');
  expect(game.read(after).crashes[0]?.cause).toBe('wall');
  expect(lightCyclesEscape('white', before, after, 3)?.alternatives).toEqual([
    { heading: 'right', x: 15, y: 1, crash: null },
    { heading: 'down', x: 13, y: 2, crash: null },
  ]);
});

test('a corner hides the rival’s action even when the local direction is clear', () => {
  const game = race(2);
  game.move(6, ['black', 'down']);
  game.move(3, ['black', 'right']);
  const before = game.move(6, ['white', 'up']);
  const after = game.move(1);
  expect(game.read(after).crashes.map((crash) => crash.cause)).toEqual([
    'wall',
    'wall',
  ]);
  expect(lightCyclesEscape('white', before, after, 3)).toBeNull();
});

test('both alternative turns can still hit trails', () => {
  const game = race(2);
  game.move(1, ['white', 'up']);
  game.move(9, ['white', 'left']);
  game.move(1, ['white', 'up']);
  game.move(2, ['white', 'right']);
  game.move(3, ['white', 'up']);
  game.move(2, ['white', 'left']);
  game.move(1, ['white', 'down']);
  game.move(1, ['white', 'right']);
  game.move(1, ['white', 'down']);
  const before = game.move(1, ['white', 'left']);
  const review = present(
    lightCyclesEscape('white', before, game.move(1), 3),
    'boxed in'
  );
  expect(review.alternatives.map((choice) => choice.crash)).toEqual([
    'trail',
    'trail',
  ]);
});

test('a phase jump cannot cross a live rider in a head-on swap', () => {
  const game = race(2, 'powers-standard');
  game.move(8, ['white', 'right', 'boost']);
  game.move(4, ['white', 'down']);
  const before = game.move(5, ['black', 'up']);
  const after = game.move(1);
  expect(game.read(before).riders.map((r) => r.drive?.power)).toEqual([
    'phase',
    'cut',
  ]);
  expect(game.read(after).crashes).toEqual([
    { seat: 'white', x: 18, y: 15, cause: 'trail' },
  ]);
  expect(lightCyclesEscape('white', before, after, 3)?.attempted).toBe('down');
});

test('shield absorption is not a crash and a later unshielded collision is', () => {
  const game = race(3, 'powers-standard');
  const before = game.move(14);
  const absorbed = game.move(1);
  const after = game.move(1);
  expect(game.read(before).riders[2]?.drive?.power).toBe('shield');
  expect(game.read(absorbed).riders[2]?.alive).toBe(true);
  expect(lightCyclesEscape('red', before, absorbed, 3)).toBeNull();
  expect(lightCyclesEscape('red', absorbed, after, 3)?.attempted).toBe('down');
});

test('an inconsistent arcade clock cannot make a speculative replay fail the game codec', () => {
  const game = race(2, 'powers-standard');
  const before = game.read(game.move(6, ['white', 'up']));
  const invalid = lightCyclesPositionCodec(2).encode({
    ...before,
    phaseTick: 999_999,
  });
  expect(lightCyclesEscape('white', invalid, game.move(1), 3)).toBeNull();
});

test('a confirmed queued turn retains the last point at which the rider could choose', () => {
  const game = race(2, '1');
  const capture = createLightCyclesEscapeCapture();
  const observe = (position: string, completed = false) =>
    capture({ side: 'white', position, tick: game.tick(), completed });
  game.move(1, ['white', 'up']);
  game.move(1, ['white', 'left']);
  const before = game.move(1, ['white', 'down']);
  expect(observe(before)).toBeNull();
  expect(observe(game.advance(1, ['white', 'right']))).toBeNull();
  const final = game.advance(2);
  expect(observe(final)).toBeNull();
  expect(observe(final, true)).toEqual({
    review: present(
      lightCyclesEscape('white', before, final, 3),
      'queued turn'
    ),
    position: final,
  });
  expect(observe(final, true)).toBeNull();
});

test('an earlier Trio crash is reviewed only in the same confirmed finish', () => {
  const game = race(3, '1');
  const before = game.move(14);
  const from = {
    side: 'red',
    position: before,
    tick: game.tick(),
    completed: false,
  } as const;
  const impact = game.move(1);
  const hit = { ...from, position: impact, tick: game.tick() };
  const final = game.move(6);
  const end = { ...from, position: final, tick: game.tick(), completed: true };
  const capture = createLightCyclesEscapeCapture();
  expect(capture(from)).toBeNull();
  expect(capture(hit)).toBeNull();
  expect(capture(end)).toEqual({
    review: present(lightCyclesEscape('red', before, impact, 3), 'Trio crash'),
    position: final,
  });
  // The same three riders can crash at identical cells on another course.
  const otherCourse = race(3, '1', 'finite').move(21);
  expect(game.read(otherCourse).crashes).toEqual(game.read(final).crashes);
  for (const mismatch of [
    { ...end, tick: hit.tick },
    { ...end, position: otherCourse },
    { ...end, position: final.replace('light-cycles-3:', 'other:') },
  ]) {
    capture(from);
    capture(hit);
    expect(capture(mismatch)).toBeNull();
  }
  for (const reset of [
    null,
    { ...hit, position: 'unreadable' },
    { ...hit, side: 'white' as const },
  ]) {
    capture(from);
    capture(hit);
    expect(capture(reset)).toBeNull();
    expect(capture(end)).toBeNull();
  }
});

test.each([
  ['chill', 4],
  ['hyper', 2],
] as const)(
  '%s handles partial steps, delayed results and rejects missing whole moves',
  (pace, cadence) => {
    const game = race(2, pace);
    const earlier = game.move(5, ['white', 'up']);
    const before = game.move(1);
    const last = game.advance(cadence - 1);
    const after = game.advance(1);
    const delayed = game.advance(12);
    const review = present(
      lightCyclesEscape('white', before, after, cadence),
      'wall'
    );
    expect(lightCyclesEscape('white', last, after, 1)).toEqual(review);
    expect(lightCyclesEscape('white', last, delayed, 13)).toEqual(review);
    expect(lightCyclesEscape('white', earlier, after, 2 * cadence)).toBeNull();
    expect(lightCyclesEscape('white', last, delayed, 12)).toBeNull();
    for (const gap of [-1, 0, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER])
      expect(lightCyclesEscape('white', before, after, gap)).toBeNull();
  }
);

test('rejects retirement, glide frames, mismatched trails, broken records and other rounds', () => {
  const game = race(2);
  const codec = lightCyclesPositionCodec(2);
  const before = game.move(6, ['white', 'up']);
  const after = game.move(1);
  const retired = codec.encode(
    retireLightCyclesRider(game.read(before), 'white')
  );
  const glide = codec.encode({ ...game.read(before), glide: 0.5 });
  const different = race(2);
  different.move(1, ['white', 'up'], ['black', 'up']);
  const wrongTrails = different.move(6, ['black', 'left']);
  expect(game.read(wrongTrails).crashes).toEqual(game.read(after).crashes);
  const laterRound = game.advance(
    LIGHT_CYCLES_CONFIG.roundOverTicks + LIGHT_CYCLES_CONFIG.countdownTicks + 93
  );
  expect(game.read(laterRound).round).toBe(2);
  for (const bad of [
    retired,
    wrongTrails,
    laterRound,
    'bad',
    after.replace('light-cycles:', 'light-cycles-4:'),
  ])
    expect(lightCyclesEscape('white', before, bad, 3)).toBeNull();
  for (const bad of [
    glide,
    'bad',
    before.replace('light-cycles:', 'unrelated:'),
  ])
    expect(lightCyclesEscape('white', bad, after, 3)).toBeNull();
});
