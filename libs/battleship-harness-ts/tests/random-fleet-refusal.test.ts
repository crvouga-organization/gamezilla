import { expect, test } from 'bun:test';
import { tapRandomFleetIfPressable } from '@libs/battleship-harness-ts/battleship-actions';

// regression: battleship-random-fleet-disabled-tap
test('asking for a random fleet while ready leaves the disabled control unpressed', async () => {
  const random = {
    isVisible: () => Promise.resolve(true),
    attribute: (name: string) =>
      Promise.resolve(name === 'disabled' ? '' : null),
    tap: () =>
      Promise.reject(
        new Error(
          'game-session-setup-random tap: native click never delivered a press'
        )
      ),
  };
  await expect(
    tapRandomFleetIfPressable(random, () => Promise.resolve())
  ).resolves.toBeUndefined();
});
