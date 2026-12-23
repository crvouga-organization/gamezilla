import { expect, test } from 'bun:test';
import { reachAccountMenu } from '@libs/harness-ts/driver-gestures';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

function unexpectedGesture(): never {
  throw new Error('Unexpected gesture');
}

function createScriptDriver(handlers: {
  readonly isVisible: (id: string) => boolean;
  readonly tap: (id: string) => void;
  readonly onHidden?: (id: string) => void;
}): Driver {
  return {
    kind: 'script',
    launch: unexpectedGesture,
    close: unexpectedGesture,
    key: unexpectedGesture,
    snapshotHtml: unexpectedGesture,
    get: (id): DriverNode => ({
      get: unexpectedGesture,
      attribute: () => Promise.resolve(null),
      tapAt: unexpectedGesture,
      drag: unexpectedGesture,
      layout: unexpectedGesture,
      selectFile: unexpectedGesture,
      input: unexpectedGesture,
      clear: unexpectedGesture,
      key: unexpectedGesture,
      scroll: unexpectedGesture,
      wait: unexpectedGesture,
      isVisible: () => Promise.resolve(handlers.isVisible(id)),
      text: unexpectedGesture,
      tap: () =>
        new Promise<void>((resolve) => {
          handlers.tap(id);
          resolve();
        }),
      expect: {
        visible: () =>
          handlers.isVisible(id)
            ? Promise.resolve()
            : Promise.reject(new Error(`${id} hidden`)),
        hidden: () => {
          handlers.onHidden?.(id);
          if (handlers.isVisible(id))
            return Promise.reject(new Error(`${id} still shown`));
          return Promise.resolve();
        },
        text: unexpectedGesture,
      },
    }),
  };
}

// regression: minimize-pressed-again-mid-transition
test('presses Minimize once while the space shrinks into its pill', async () => {
  let pressed = false;
  let minimized = false;
  let minimizeTaps = 0;
  const ui = createScriptDriver({
    isVisible: (id) =>
      (id === Handles.spaceClose && !minimized) ||
      (id === Handles.statusCurrentUser && minimized),
    tap: (id) => {
      if (id !== Handles.spaceClose) throw new Error(`tap ${id}`);
      minimizeTaps += 1;
      if (pressed) {
        minimized = true;
        throw new Error(
          'timeout waiting for \'[data-testid="space-close"]\' to be actionable; the element is gone'
        );
      }
      pressed = true;
    },
    onHidden: (id) => {
      if (id === Handles.spaceClose && pressed) minimized = true;
    },
  });
  const account = await reachAccountMenu(ui, 20_000);
  expect(await account.isVisible()).toBe(true);
  expect(minimizeTaps).toBe(1);
});

// regression: minimize-waits-out-earlier-space-screen
test('presses Minimize again when it went back to an earlier screen of the space', async () => {
  let depth = 2;
  let minimizeTaps = 0;
  const ui = createScriptDriver({
    isVisible: (id) =>
      (id === Handles.spaceClose && depth > 0) ||
      (id === Handles.statusCurrentUser && depth === 0),
    tap: (id) => {
      if (id !== Handles.spaceClose) throw new Error(`tap ${id}`);
      minimizeTaps += 1;
      depth -= 1;
    },
  });
  const account = await reachAccountMenu(ui, 20_000);
  expect(await account.isVisible()).toBe(true);
  expect(minimizeTaps).toBe(2);
});
