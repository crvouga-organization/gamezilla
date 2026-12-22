import { expect, test } from 'bun:test';
import { switchSpaceGame } from '@libs/game-session-harness-ts/game-navigation';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { fakeProductHarness } from './fake-product-harness';

const TILE = Handles.gameMenu('some-game');
const FRIENDS = Handles.gameChoice('vs-human');

type ScreenChange = {
  readonly oldScreenMs: number;
  readonly then: 'both screens' | 'an empty page';
  readonly thenMs: number;
};

const ONE_OVER_THE_OTHER: ScreenChange = {
  oldScreenMs: 40,
  then: 'both screens',
  thenMs: 20,
};

type Screen = {
  readonly shows: readonly string[];
  readonly phase?: string;
  readonly leadsTo: Readonly<Record<string, string>>;
};

const SCREENS: Readonly<Record<string, Screen>> = {
  'the finished game': {
    shows: ['game-session-content', Handles.navBack],
    phase: 'ended',
    leadsTo: { [Handles.navBack]: 'its setup' },
  },
  'its setup': {
    shows: ['game-session-content', Handles.navBack],
    phase: 'none',
    leadsTo: { [Handles.navBack]: 'its choices' },
  },
  'its choices': {
    shows: [Handles.gameChoices, FRIENDS, Handles.navBack],
    leadsTo: { [Handles.navBack]: 'the games' },
  },
  'the games': { shows: [TILE], leadsTo: { [TILE]: 'the next choices' } },
  'the next choices': {
    shows: [Handles.gameChoices, FRIENDS, Handles.navBack],
    leadsTo: { [FRIENDS]: 'the next setup' },
  },
  'the next setup': {
    shows: ['game-session-content', Handles.navBack],
    phase: 'none',
    leadsTo: {},
  },
};

type Place = {
  screen: string;
  previous: { readonly screen: string; readonly leftAt: number } | null;
};

const screenCalled = (name: string): Screen => present(SCREENS[name], name);

function screensAt(
  { screen, previous }: Place,
  change: ScreenChange,
  now: number
): readonly Screen[] {
  const after = screenCalled(screen);
  if (previous === null) return [after];
  const before = screenCalled(previous.screen);
  const age = now - previous.leftAt;
  if (age < change.oldScreenMs) return [before];
  if (age >= change.oldScreenMs + change.thenMs) return [after];
  return change.then === 'both screens' ? [before, after] : [];
}

function leadsTo(
  { screen }: Place,
  shown: readonly Screen[],
  handle: string
): string {
  const current = screenCalled(screen);
  const next = current.leadsTo[handle];
  const onlyTheBarIsLeft = shown.length === 0;
  if (next === undefined || !(onlyTheBarIsLeft || shown.includes(current)))
    throw new Error(`${handle} is already going away`);
  return next;
}

function pageOf(
  look: () => readonly Screen[],
  press: (handle: string) => void
) {
  const screenWith = (handle: string) =>
    look().find(({ shows }) => shows.includes(handle));
  return {
    get: (handle: string) => ({
      isVisible: async () => screenWith(handle) !== undefined,
      attribute: async (name: string) => {
        const screen = screenWith(handle);
        return name === 'data-phase' ? (screen?.phase ?? null) : null;
      },
      layout: async () => null,
      tap: async () => press(handle),
    }),
    snapshotHtml: async () => '<main></main>',
  };
}

function slowSpace({
  lostPresses = 0,
  readMs = 0,
  change = ONE_OVER_THE_OTHER,
}: {
  readonly lostPresses?: number;
  readonly readMs?: number;
  readonly change?: ScreenChange;
}) {
  let now = 0;
  const place: Place = { screen: 'the finished game', previous: null };
  const pressed: string[] = [];
  const look = (): readonly Screen[] => {
    const seen = screensAt(place, change, now);
    now += readMs;
    return seen;
  };
  const press = (handle: string): void => {
    pressed.push(handle);
    const next = leadsTo(place, screensAt(place, change, now), handle);
    if (pressed.length <= lostPresses) return;
    place.previous = { screen: place.screen, leftAt: now };
    place.screen = next;
  };
  const s = fakeProductHarness({
    actors: new Map([['bob', { ui: pageOf(look, press) }]]),
    harness: { composition: { app: { turnGames: { games: [] } } } },
    session: {
      scheduler: {
        virtual: false,
        clock: { now: () => now },
        starvedAdvances: () => 0,
      },
      advanceTime: async (ms: number) => {
        now += ms;
      },
      waitForIdle: async () => {},
    },
  });
  return { s, pressed, shown: () => place.screen };
}

const ONE_PRESS_PER_SCREEN = [
  Handles.navBack,
  Handles.navBack,
  Handles.navBack,
  TILE,
  FRIENDS,
];

test('Bob goes from a finished game to the next one with one press per screen, although every old screen stays for a moment', async () => {
  const { s, pressed, shown } = slowSpace({});
  await Promise.resolve(switchSpaceGame.act(s, 'bob', 'some-game'));
  expect(shown()).toBe('the next setup');
  expect(pressed).toEqual(ONE_PRESS_PER_SCREEN);
});

test('Bob presses once per screen at whatever moment the old screen goes away and leaves the page empty', async () => {
  for (let oldScreenMs = 20; oldScreenMs < 40; oldScreenMs += 1) {
    const { s, pressed, shown } = slowSpace({
      readMs: 3,
      change: { oldScreenMs, then: 'an empty page', thenMs: 30 },
    });
    await Promise.resolve(switchSpaceGame.act(s, 'bob', 'some-game'));
    expect(shown()).toBe('the next setup');
    expect(pressed).toEqual(ONE_PRESS_PER_SCREEN);
  }
});

test('Bob presses again when his press had no effect', async () => {
  const { s, pressed, shown } = slowSpace({ lostPresses: 1 });
  await Promise.resolve(switchSpaceGame.act(s, 'bob', 'some-game'));
  expect(shown()).toBe('the next setup');
  expect(pressed).toEqual([Handles.navBack, ...ONE_PRESS_PER_SCREEN]);
});
