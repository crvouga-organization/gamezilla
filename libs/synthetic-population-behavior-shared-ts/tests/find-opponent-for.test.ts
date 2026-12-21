import { expect, test } from 'bun:test';
import {
  findOpponentFor,
  stopSearch,
} from '@libs/synthetic-population-behavior-shared-ts/game-automation';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { automationDriver, stubDriver, stubNode } from './automation-driver';

const MENU = Handles.gameMenu('counting');
const FIND_AN_OPPONENT = Handles.gameChoice('multiplayer');
const HUB = 'multiplayer-find';
const TIMED = ['1+0', '5+0', '5+3'];

function choiceOf(clock: string): string {
  return `multiplayer-time-control-${clock.replace('+', '-')}`;
}

function countingSpace(hubClock: string, offered: readonly string[]) {
  const visible = new Set<string>([MENU]);
  const attributes = new Map([[`${choiceOf(hubClock)}:aria-pressed`, 'true']]);
  const harness = automationDriver({
    visible,
    attributes,
    onTap: (id) => {
      if (id === MENU) visible.add(FIND_AN_OPPONENT);
      if (id === FIND_AN_OPPONENT) {
        visible.add(HUB);
        for (const clock of offered) visible.add(choiceOf(clock));
      }
      const chosen = offered.find((clock) => id === choiceOf(clock));
      if (chosen === undefined) return;
      for (const clock of offered)
        attributes.set(`${choiceOf(clock)}:aria-pressed`, 'false');
      attributes.set(`${choiceOf(chosen)}:aria-pressed`, 'true');
    },
  });
  return harness;
}

test('a Synthetic User looks at the time control the waiting person chose', async () => {
  const { driver, actions } = countingSpace('5+0', TIMED);
  expect(
    await findOpponentFor(driver, { gameId: 'counting', timeControl: '5+3' })
  ).toBe(true);
  expect(actions).toContain('multiplayer-time-control-5-3');
  expect(actions.at(-1)).toBe(HUB);
});

test("a hub already on the person's time control is left as it is", async () => {
  const { driver, actions } = countingSpace('5+3', TIMED);
  expect(
    await findOpponentFor(driver, { gameId: 'counting', timeControl: '5+3' })
  ).toBe(true);
  expect(actions).not.toContain('multiplayer-time-control-5-3');
  expect(actions.at(-1)).toBe(HUB);
});

// regression: synthetic-user-joins-another-time-control
test('a Synthetic User never looks at another time control than the person chose', async () => {
  const { driver, actions } = countingSpace('5+0', ['1+0', '5+0']);
  expect(
    await findOpponentFor(driver, { gameId: 'counting', timeControl: '5+3' })
  ).toBe(false);
  expect(actions).not.toContain(HUB);
});

test('an untimed game is found without choosing a clock', async () => {
  const { driver, actions } = countingSpace('5+0', []);
  expect(
    await findOpponentFor(driver, { gameId: 'counting', timeControl: '5+3' })
  ).toBe(true);
  expect(actions.at(-1)).toBe(HUB);
});

test('a match found while stopping a search takes priority over a new opponent', async () => {
  let matched = false;
  const driver = stubDriver((id) =>
    stubNode({
      isVisible: () =>
        Promise.resolve(id === 'multiplayer-game' ? matched : true),
      tap: () =>
        new Promise<void>((resolve) => {
          expect(id).toBe('multiplayer-stop');

          resolve();
        }),
      wait: (state, options) =>
        new Promise<void>((resolve) => {
          if (id === 'multiplayer-waiting') {
            expect(state).toBe('hidden');
            resolve();
            return;
          }
          expect(id).toBe(HUB);
          expect(state).toBe('visible');
          expect(options?.visibleOr).toContain('multiplayer-game');
          matched = true;

          resolve();
        }),
    })
  );
  expect(await stopSearch(driver)).toBe('matched');
});
