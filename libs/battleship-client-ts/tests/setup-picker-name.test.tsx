import { expect, test } from 'bun:test';
import { BattleshipSetupBoard } from '@libs/battleship-client-ts/battleship-setup-board';
import { TaskSession } from '@pkgs/ui-semantic-client-ts/testing';

import userEvent from '@testing-library/user-event';
import { createSignal, untrack } from 'solid-js';
import { byTestId, renderBoard } from './render';

// regression: battleship-ship-picker-label-in-name
test('ship picker names its purpose and whole visible selection through placement', async () => {
  const [fleet, setFleet] = createSignal('');
  renderBoard(() => (
    <TaskSession>
      <BattleshipSetupBoard
        setup={fleet()}
        side="white"
        locked={false}
        testId="setup"
        onChange={setFleet}
      />
    </TaskSession>
  ));
  const user = userEvent.setup();
  const carrier = () => byTestId('setup-ship-carrier');
  expect(carrier()).toHaveAccessibleName(/Carrier/);
  await user.click(byTestId('setup-cell-a1'));
  expect(carrier()).toHaveAttribute('data-bow', 'a1');
  await user.click(byTestId('setup-cell-b1'));
  expect(untrack(fleet)).toBe('fleet:carrier@a1v');
  byTestId('setup-cell-a1').focus();
  await user.keyboard(' ');
  await user.click(byTestId('setup-cell-b1'));
  expect(untrack(fleet)).toBe('fleet:carrier@b1v');
  expect(byTestId('setup-cell-b1')).toHaveAccessibleName('B1: Carrier');
});
