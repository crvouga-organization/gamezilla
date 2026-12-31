import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createVirtualClock } from '@platform/test-runtime-shared/clock';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { ElementNotFoundError } from '@platform/ui-testing-shared/element-not-found-error';
import { Handles } from '@product/test-ids-shared/handles';
import type {
  ActorHandle,
  ActorHarness,
} from '@product/test-world-harness/actor-ui';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import { shownText } from '@product/test-world-harness/observations';
import { chooseOfflineCommand } from '@product/test-world-harness/offline-gestures';
import { unwired, unwiredDriver, unwiredDriverNode } from './unwired-driver';

const unused = (): never => {
  throw new Error('Unexpected gesture');
};

function scriptedUi(script: {
  readonly visible: (id: string) => boolean;
  readonly tap?: (id: string) => void;
  readonly text?: (id: string) => string;
}): Driver {
  return {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: () => Promise.resolve(null),
    get: (id): DriverNode => ({
      get: unused,
      attribute: async () => null,
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      wait: unused,
      isVisible: async () => script.visible(id),
      text: async () => (script.text ?? unused)(id),
      tap: async () => (script.tap ?? unused)(id),
      expect: { visible: unused, hidden: unused, text: unused },
    }),
  };
}

function harnessWith(actorId: string, ui: Driver): ActorHarness {
  const clock = createVirtualClock();
  return {
    actors: new Map<string, ActorHandle>([
      [actorId, { id: actorId, ui, currentPath: async () => '/' }],
    ]),
    runtime: { launchActor: unwired },
    session: {
      scheduler: { virtual: true, clock, starvedAdvances: () => 0 },
      advanceTime: (ms: number) => Promise.resolve(clock.advance(ms)),
      waitForIdle: () => Promise.resolve(),
      ports: {
        timers: createHarnessClock().timers,
        ui: { kind: 'bun-webview', webOrigin: 'http://app.test' },
      },
    },
  };
}

// regression: return-to-tabs-compact-account-stack
test('a compact Account screen returns to the tabs through Settings', async () => {
  const stack = ['profile', 'settings', 'account'];
  const ui = scriptedUi({
    visible: (id) =>
      id === Handles.tabProfile
        ? stack.at(-1) === 'profile'
        : id === Handles.navBack && stack.length > 1,
    tap: (id) => {
      if (id !== Handles.navBack) throw new Error(`tap ${id}`);
      stack.pop();
    },
  });
  await Promise.resolve(
    returnToTabs.act(harnessWith('alice_phone', ui), 'alice_phone')
  );
  expect(stack).toEqual(['profile']);
});

// regression: deletion-modal-closes-between-reads
test('a dialog that closes between its reads has no text to show', async () => {
  const ui = scriptedUi({
    visible: (id) => id === 'privacy-delete-modal',
    text: (id) => {
      throw new ElementNotFoundError(`testId("${id}")`);
    },
  });
  expect(
    await shownText(harnessWith('alice', ui), 'alice', ['privacy-delete-modal'])
  ).toBeNull();
});

test('Work online waits for the shell before reading its offline indicator', async () => {
  let shown = false;
  const gestures: string[] = [];
  const ui = unwiredDriver({
    get: (id) =>
      unwiredDriverNode({
        isVisible: async () =>
          shown &&
          (id === Handles.statusWorkOffline ||
            id === Handles.statusCurrentUser),
        wait: async () => {
          expect(id).toBe(Handles.statusCurrentUser);
          shown = true;
        },
        key: async (key) => {
          gestures.push(key);
        },
        clear: async () => {
          gestures.push('clear');
        },
        input: async (value) => {
          gestures.push(value);
        },
        expect: {
          visible: async () => {
            expect(id).toBe(Handles.commandPaletteInput);
          },
          hidden: unused,
          text: unused,
        },
      }),
  });
  await chooseOfflineCommand(harnessWith('alice', ui), 'alice', 'online');
  expect(gestures).toEqual(['commandPalette', 'clear', 'Work online', 'enter']);
});
