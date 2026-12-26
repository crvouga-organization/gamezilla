import { expect, test } from 'bun:test';
import { tapSpaceBarControl } from '@product/spaces-harness/space-bar-gestures';
import { Handles } from '@product/test-ids-shared/handles';
import type { HarnessActor } from '@product/test-world-harness/harness';

type TapOptions = { readonly timeoutMs?: number };
type FakeDriver = HarnessActor['ui'];
type FakeNode = ReturnType<FakeDriver['get']>;

const unused = (): never => {
  throw new Error('unexpected driver operation');
};

function timeoutError(message: string): Error {
  const error = new Error(message);
  error.name = 'TimeoutError';
  return error;
}

function uiTestTimeoutError(message: string): Error {
  const error = new Error(message);
  error.name = 'UiTestError';
  return error;
}

function fakeUi(handlers: {
  readonly isVisible: (id: string) => Promise<boolean>;
  readonly tap: (id: string, options?: TapOptions) => Promise<void>;
  readonly hidden?: (id: string, options?: TapOptions) => Promise<void>;
}): FakeDriver {
  const node = (id: string): FakeNode => ({
    get: unused,
    attribute: unused,
    tapAt: unused,
    drag: unused,
    layout: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    wait: unused,
    text: unused,
    isVisible: () => handlers.isVisible(id),
    tap: (options?: TapOptions) => handlers.tap(id, options),
    expect: {
      visible: unused,
      text: unused,
      hidden: (options?: TapOptions) =>
        handlers.hidden ? handlers.hidden(id, options) : Promise.resolve(),
    },
  });
  return {
    kind: 'fake-space-bar',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: async () => '',
    get: node,
  };
}

// regression: game-result-delays-space-stop-cleanup
test('tapSpaceBarControl bounds tap timeout before checking a late game result', async () => {
  const tapTimeouts: number[] = [];
  const taps: string[] = [];
  let resultOpen = false;
  const ui = fakeUi({
    isVisible: async (id) => id === 'game-result-close' && resultOpen,
    tap: async (id, options) => {
      taps.push(id);
      if (id === Handles.spaceStop) {
        tapTimeouts.push(options?.timeoutMs ?? Number.POSITIVE_INFINITY);
        if (tapTimeouts.length === 1) {
          resultOpen = true;
          throw timeoutError('Timed out waiting for space-stop to be visible');
        }
        expect(resultOpen).toBe(false);
        return;
      }
      if (id === 'game-result-close') {
        resultOpen = false;
      }
    },
  });

  await tapSpaceBarControl(ui, Handles.spaceStop, 40_000);

  expect(tapTimeouts[0]).toBeLessThanOrEqual(1_500);
  expect(taps).toEqual([
    Handles.spaceStop,
    'game-result-close',
    Handles.spaceStop,
  ]);
});

test('tapSpaceBarControl retries timed-out UiTestError slices across the full budget when no game result appears', async () => {
  const tapTimeouts: number[] = [];
  let attempts = 0;
  const ui = fakeUi({
    isVisible: async () => false,
    tap: async (id, options) => {
      expect(id).toBe(Handles.spaceStop);
      attempts += 1;
      tapTimeouts.push(options?.timeoutMs ?? 0);
      if (attempts < 3) {
        throw uiTestTimeoutError(
          'Bun.WebView: click timed out after 1500ms; node hidden'
        );
      }
    },
  });

  await tapSpaceBarControl(ui, Handles.spaceStop, 5_000);

  expect(attempts).toBe(3);
  expect(tapTimeouts).toEqual([1_500, 1_500, 1_500]);
});

test('tapSpaceBarControl rethrows non-timeout errors immediately without retrying', async () => {
  let attempts = 0;
  const freeze = new Error('The main thread froze');
  freeze.name = 'MainThreadFreezeError';
  const ui = fakeUi({
    isVisible: async () => false,
    tap: async () => {
      attempts += 1;
      throw freeze;
    },
  });

  await expect(tapSpaceBarControl(ui, Handles.spaceStop, 40_000)).rejects.toBe(
    freeze
  );
  expect(attempts).toBe(1);
});
