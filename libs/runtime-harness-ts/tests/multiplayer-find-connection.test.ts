import { expect, test } from 'bun:test';
import { tapFindOpponent } from '@libs/runtime-harness-ts/multiplayer-journey';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

// regression: multiplayer-find-before-screen-mount
test('Find observes connection readiness after the multiplayer screen mounts', async () => {
  let mounted = false;
  let online = false;
  let controlled = false;
  let accepted = false;
  const unused = (): never => {
    throw new Error('Unexpected gesture');
  };
  const ui: Driver = {
    kind: 'mounting-multiplayer',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: unused,
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      scroll: unused,
      key: unused,
      isVisible: () => Promise.resolve(false),
      text: unused,
      wait: (state) =>
        new Promise<void>((resolve) => {
          expect(id).toBe('multiplayer-find');
          expect(state).toBe('enabled');
          controlled = online;

          resolve();
        }),
      tap: () =>
        new Promise<void>((resolve) => {
          mounted = true;
          accepted = online && controlled;

          resolve();
        }),
      expect: {
        visible: () =>
          new Promise<void>((resolve) => {
            expect(id).toBe('multiplayer-find');
            mounted = true;

            resolve();
          }),
        text: unused,
        hidden: () => {
          expect(id).toBe('multiplayer-offline');
          if (mounted) online = true;
          return Promise.resolve();
        },
      },
    }),
  };
  await tapFindOpponent(ui);
  expect(accepted).toBe(true);
});
