// regression: battleship-spatial-harness-missing-mode
import { expect, test } from 'bun:test';
import {
  establishBattleship,
  rotateBattleshipShip,
  showFleetSetup,
} from '@product/battleship-harness/battleship-actions';
import {
  RED_FLEET,
  RED_SHIP_CELLS,
} from '@product/battleship-harness/battleship-fixtures';
import {
  battleshipView,
  shipCells,
} from '@product/battleship-harness/battleship-view';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { cutConnection } from '@product/test-world-harness/platform';
import { openHarness } from './open-battleship-harness';

// regression: battleship-ready-fleet-disconnect-timeout
// regression: battleship-locked-spatial-picker-harness
test('a disconnected ready fleet does not open a disabled ship picker', async () => {
  await using s = await openHarness();
  await s.apply(establishBattleship, {
    host: 'alice',
    first: 'alice',
    second: 'bob',
    active: true,
    chooseSetups: false,
  });
  await s.apply(configureGameSessionChoice, 'bob', {
    operation: 'setup',
    setup: RED_FLEET,
  });
  await s.apply(showFleetSetup, 'bob');
  const before = await s.read(battleshipView, 'bob');
  expect(before.screen.mySide).toBe('black');
  expect(before.screen.current?.setupReady).toContain('black');
  expect(before.screen.connected).toBe(true);
  expect(shipCells(before.setup, 'carrier')).toEqual(RED_SHIP_CELLS.carrier);
  await cutConnection({ s }, 'bob');
  await s.apply(rotateBattleshipShip, 'bob', 'carrier');
  const after = await s.read(battleshipView, 'bob');
  expect(after.screen.connected).toBe(false);
  expect(after.setup).toEqual(before.setup);
});
