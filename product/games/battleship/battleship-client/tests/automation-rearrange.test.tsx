import { afterEach, expect, test } from 'bun:test';
import { BattleshipSetupBoard } from '@product/battleship-client/battleship-setup-board';
import { battleshipAutomation } from '@product/battleship-shared/battleship-automation';
import { placeShipOnSetupBoard } from '@product/battleship-shared/battleship-setup-gestures';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import {
  createSolidDomDriver,
  type SolidDomDriver,
} from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { createSignal } from 'solid-js';

const BLUE =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
const RED =
  'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h';
const CROSSING =
  'fleet:carrier@b1h;battleship@g2v;cruiser@a5h;submarine@a7h;destroyer@a9h';

const session: { driver: SolidDomDriver | undefined } = { driver: undefined };
afterEach(async () => {
  await session.driver?.close();
  session.driver = undefined;
});

function setupBoardDriver(initial: string) {
  const time = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const [setup, setSetup] = createSignal(initial);
  const changes: string[] = [];
  const board = createSolidDomDriver({
    clock: time.clock,
    pump: async () => {
      time.clock.advance(1);
      await Promise.resolve();
    },
    harness: {
      createRoot: () => () => (
        <I18nProvider i18n={i18n}>
          <ClockProvider clock={time.clock} timers={time.timers}>
            <TaskContext>
              <BattleshipSetupBoard
                setup={setup()}
                side="white"
                locked={false}
                testId="setup"
                onChange={(next) => {
                  changes.push(next);
                  setSetup(next);
                }}
              />
            </TaskContext>
          </ClockProvider>
        </I18nProvider>
      ),
    },
  });
  return { board, setup, changes };
}

test.each([
  ['an empty board', ''],
  ['another whole fleet', BLUE],
  ['a fleet in the way of the new one', CROSSING],
])(
  'the game automation arranges a whole fleet over %s',
  async (_name, initial) => {
    // regression: battleship-arrange-over-fleet
    const { board, setup } = setupBoardDriver(initial);
    session.driver = board;
    await session.driver.launch();
    await battleshipAutomation.arrange?.(session.driver, 'setup', RED);
    expect(setup()).toBe(RED);
  }
);

test('phone multiplayer setup arranges the literal fleet on the whole board', async () => {
  // regression: battleship-phone-setup-automation
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  try {
    const { board, setup } = setupBoardDriver(BLUE);
    session.driver = board;
    await session.driver.launch();
    await session.driver.get('setup-cell-a1').expect.visible();
    await battleshipAutomation.arrange?.(session.driver, 'setup', RED);
    expect(setup()).toBe(RED);
    await session.driver.get('setup-cell-j10').expect.visible();
  } finally {
    await session.driver?.close();
    session.driver = undefined;
    if (original) Object.defineProperty(window, 'matchMedia', original);
    else Reflect.deleteProperty(window, 'matchMedia');
  }
});

// regression: battleship-inert-overview-skips-harness-input
// regression: battleship-carrier-setup-lineup-timeout
test('the setup adapter attempts Carrier at G1 through the grid', async () => {
  const mounted = setupBoardDriver('');
  session.driver = mounted.board;
  await session.driver.launch();
  await placeShipOnSetupBoard(
    session.driver,
    'setup',
    { ship: 'carrier', cell: 'g1', orientation: 'h' },
    true
  );
  await session.driver.get('setup-cell-g1').expect.visible();
  expect(await session.driver.get('setup-refusal').text()).toContain(
    'run off the board'
  );
  expect(mounted.setup()).toBe('');
});

test('a refused bow leaves a previously placed ship where it was before turning', async () => {
  const fleet = 'fleet:carrier@a1h';
  const mounted = setupBoardDriver(fleet);
  session.driver = mounted.board;
  await session.driver.launch();
  await placeShipOnSetupBoard(
    session.driver,
    'setup',
    { ship: 'carrier', cell: 'a8', orientation: 'v' },
    true
  );
  expect(mounted.changes).toEqual(['fleet:carrier@a1v', fleet]);
  expect(mounted.setup()).toBe(fleet);
});
