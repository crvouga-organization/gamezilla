import type {
  Driver,
  DriverNode,
  DriverWaitOptions,
  UiWaitOptions,
  WaitState,
  WaitTextCondition,
} from '@platform/ui-testing-shared/driver';
import {
  isWaitTextCondition,
  waitTextMatches,
} from '@platform/ui-testing-shared/driver';
import {
  runExpectHidden,
  runExpectText,
  runExpectVisible,
} from '@platform/ui-testing-shared/driver-expect';
import {
  hasErrorTexts,
  hasInventory,
} from '@platform/ui-testing-shared/inventory';
import { TimeoutError } from '@platform/ui-testing-shared/timeout-error';
import type { PollHarness } from '@product/test-world-harness/actor-ui';
import { pollUntil } from '@product/test-world-harness/actor-ui';
import type {
  HarnessActor,
  ProductHarness,
} from '@product/test-world-harness/harness';

const DEFAULT_WAIT_MS = 5_000;
const LOOK_AGAIN_MS = 50;

type Waiting = {
  readonly s: PollHarness;
  readonly ui: Driver;
  readonly node: DriverNode;
};

async function isOn(node: DriverNode): Promise<boolean> {
  return (
    (await node.isVisible()) &&
    (await node.attribute('disabled')) === null &&
    (await node.attribute('aria-disabled')) !== 'true'
  );
}

async function textIs(
  node: DriverNode,
  condition: WaitTextCondition
): Promise<boolean> {
  if (!(await node.isVisible())) return false;
  const actual = await node.text();
  return waitTextMatches(
    condition.exact === false ? actual : (actual?.trim() ?? null),
    condition
  );
}

async function holds(
  { ui, node }: Waiting,
  state: WaitState | WaitTextCondition,
  visibleOr: readonly string[]
): Promise<boolean> {
  if (isWaitTextCondition(state)) return textIs(node, state);
  if (state === 'enabled') return isOn(node);
  if ((await node.isVisible()) === (state === 'visible')) return true;
  for (const id of visibleOr) if (await ui.get(id).isVisible()) return true;
  return false;
}

async function waitInVirtualTime(
  waiting: Waiting,
  state: WaitState | WaitTextCondition,
  options: DriverWaitOptions
): Promise<void> {
  const maxMs = options.timeoutMs ?? DEFAULT_WAIT_MS;
  const what = options.description ?? JSON.stringify(state);
  try {
    await pollUntil(
      waiting.s,
      async () =>
        (await holds(waiting, state, options.visibleOr ?? [])) ? true : null,
      { maxMs, stepMs: LOOK_AGAIN_MS, description: what }
    );
  } catch (cause) {
    throw new TimeoutError(
      `Timed out after ${String(maxMs)}ms waiting for ${what}`,
      maxMs,
      { cause }
    );
  }
}

function patientNode(
  { s, ui, node }: Waiting,
  name: string,
  within: (testId: string) => DriverNode
): DriverNode {
  const wait: DriverNode['wait'] = (state, options = {}) =>
    waitInVirtualTime({ s, ui, node }, state, {
      ...options,
      description: `${options.description ?? 'state'} of ${name}`,
    });
  const shown = (options?: UiWaitOptions) => wait('visible', options);
  return {
    get: within,
    attribute: (attribute) => node.attribute(attribute),
    tap: async (options) => {
      await shown(options);
      await node.tap(options);
    },
    tapAt: async (position, options) => {
      await shown();
      await node.tapAt(position, options);
    },
    drag: async (from, to, options) => {
      await shown();
      await node.drag(from, to, options);
    },
    layout: () => node.layout(),
    input: async (text, options) => {
      await shown(options);
      await node.input(text, options);
    },
    selectFile: async (file) => {
      await shown();
      await node.selectFile(file);
    },
    clear: () => node.clear(),
    key: (key, phase) => node.key(key, phase),
    scroll: (direction, amount) => node.scroll(direction, amount),
    wait,
    expect: {
      visible: (options) => runExpectVisible({ wait }, options),
      hidden: (options) => runExpectHidden({ wait }, options),
      text: (expected, options) => runExpectText({ wait }, expected, options),
    },
    isVisible: () => node.isVisible(),
    text: () => node.text(),
  };
}

export function patientDriver(s: PollHarness, ui: Driver): Driver {
  return {
    kind: ui.kind,
    launch: () => ui.launch(),
    close: () => ui.close(),
    get: (testId) => {
      const node = ui.get(testId);
      return patientNode({ s, ui, node }, testId, (inner) => {
        const part = node.get(inner);
        return patientNode({ s, ui, node: part }, inner, (id) => part.get(id));
      });
    },
    key: (key) => ui.key(key),
    snapshotHtml: (options) => ui.snapshotHtml(options),
    activate: async () => {
      await ui.activate?.();
    },
    activeFocus: async () => (await ui.activeFocus?.()) ?? null,
    ...(hasErrorTexts(ui) ? { errorTexts: () => ui.errorTexts() } : {}),
    ...(hasInventory(ui) ? { inventory: () => ui.inventory() } : {}),
  };
}

export function waitPatiently(s: ProductHarness): void {
  const { launchActor } = s.runtime;
  s.runtime = {
    ...s.runtime,
    launchActor: async (id, initialPath): Promise<HarnessActor> => {
      const actor = await launchActor(id, initialPath);
      return { ...actor, ui: patientDriver(s, actor.ui) };
    },
  };
}
