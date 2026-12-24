import { expect, test } from 'bun:test';
import type { PollHarness } from '@product/test-world-harness/actor-ui';
import type {
  Driver,
  DriverNode,
} from '@platform/ui-testing-shared/driver';
import { patientDriver } from '../src/patient-driver';

type Gesture = { readonly what: string; readonly timeoutMs?: number };

const notNeeded = () => Promise.reject(new Error('no test needs this gesture'));

function nameField(gestures: Gesture[]): DriverNode {
  const node: DriverNode = {
    get: () => node,
    isVisible: async () => true,
    attribute: async () => null,
    text: async () => null,
    layout: async () => null,
    tap: async (options) => {
      gestures.push({ what: 'tap', ...options });
    },
    input: async (text, options) => {
      gestures.push({ what: `type ${text}`, ...options });
    },
    tapAt: notNeeded,
    drag: notNeeded,
    selectFile: notNeeded,
    clear: notNeeded,
    key: notNeeded,
    scroll: notNeeded,
    wait: notNeeded,
    expect: { visible: notNeeded, hidden: notNeeded, text: notNeeded },
  };
  return node;
}

function pageWith(node: DriverNode): Driver {
  return {
    kind: 'fake',
    launch: notNeeded,
    close: notNeeded,
    get: () => node,
    key: notNeeded,
    snapshotHtml: async () => null,
  };
}

const STANDING_STILL: PollHarness = {
  actors: new Map(),
  session: {
    scheduler: {
      virtual: true,
      clock: {
        now: () => 0,
        advance: () => {},
        set: () => {},
        reset: () => {},
      },
      starvedAdvances: () => 0,
    },
    ports: {
      timers: {
        setTimeout: () => 0,
        clearTimeout: () => {},
        setInterval: () => 0,
        clearInterval: () => {},
      },
    },
    advanceTime: async () => {},
    waitForIdle: async () => {},
  },
};

test('the browser learns how long a press or some typing may take', async () => {
  const gestures: Gesture[] = [];
  const field = patientDriver(
    STANDING_STILL,
    pageWith(nameField(gestures))
  ).get('name');
  await field.tap({ timeoutMs: 1_500 });
  await field.input('Alice', { timeoutMs: 2_500 });
  expect(gestures).toEqual([
    { what: 'tap', timeoutMs: 1_500 },
    { what: 'type Alice', timeoutMs: 2_500 },
  ]);
});
