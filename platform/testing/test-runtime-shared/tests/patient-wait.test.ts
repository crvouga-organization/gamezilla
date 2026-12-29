import { expect, test } from 'bun:test';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { NotThereYet } from '@platform/test-runtime-shared/not-there-yet';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Screen = { game: string | null; looks: number };

const system = defineSystem({
  name: 'screen',
  runtimes: [
    defineRuntime({
      default: true,
      name: 'virtual',
      create: () => virtualTimeRuntime(),
    }),
  ],
  create(session): Screen {
    const screen: Screen = { game: null, looks: 0 };
    session.ports.timers.setTimeout(() => {
      screen.game = 'chess';
    }, 120);
    return screen;
  },
});

function shownGame(screen: Screen): string {
  screen.looks += 1;
  if (screen.game === null) throw new NotThereYet('no game is drawn');
  return screen.game;
}

// regression: wait-gave-up-before-the-screen-was-drawn
test('a wait looks again while its screen is not drawn yet', async () => {
  await using s = await system.run({ seed: 1 });
  await expect(s.read(shownGame)).rejects.toThrow('no game is drawn');
  expect(await s.until(shownGame)).toBe('chess');
  expect(await s.read((screen) => screen.looks)).toBeGreaterThan(2);
});

test('a wait that never sees its screen says what was missing', async () => {
  await using s = await system.run({ seed: 1 });
  await expect(s.until(shownGame, { maxMs: 50 })).rejects.toThrow(
    'last value: no game is drawn'
  );
});

test('a wait stops at once at any other failure', async () => {
  await using s = await system.run({ seed: 1 });
  await expect(
    s.until((screen) => {
      screen.looks += 1;
      throw new Error('the app crashed');
    })
  ).rejects.toThrow('the app crashed');
  expect(await s.read((screen) => screen.looks)).toBe(1);
});
