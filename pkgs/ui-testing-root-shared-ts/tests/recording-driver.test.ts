import { describe, expect, test } from 'bun:test';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import { recordingDriver } from '@pkgs/ui-testing-root-shared-ts/recording-driver';
import type {
  StepMeta,
  StepRecorder,
} from '@pkgs/ui-testing-root-shared-ts/step-recorder';
import { performUiOp } from '@pkgs/ui-testing-root-shared-ts/ui-op';

type FakeTree = { readonly spawn: (path: string[]) => DriverNode };

function fakeTree(log: string[]): FakeTree {
  const tree: FakeTree = { spawn: (path) => fakeNode(log, path, tree) };
  return tree;
}

function logOp(log: string[], entry: string): Promise<void> {
  log.push(entry);
  return Promise.resolve(undefined);
}

function fakeNode(log: string[], path: string[], tree: FakeTree): DriverNode {
  return {
    get: (id) => tree.spawn([...path, id]),
    tap: () => logOp(log, `tap ${path.join('.')}`),
    tapAt: () => logOp(log, 'tapAt'),
    drag: () => logOp(log, 'drag'),
    layout: () => Promise.resolve({ x: 10, y: 20, width: 100, height: 40 }),
    selectFile: () => Promise.resolve(undefined),
    input: (text) => logOp(log, `input ${text}`),
    clear: () => logOp(log, 'clear'),
    key: (key) => logOp(log, `key ${key}`),
    scroll: (dir) => logOp(log, `scroll ${dir}`),
    wait: () => logOp(log, 'wait'),
    expect: {
      visible: () => logOp(log, `visible ${path.join('.')}`),
      hidden: () => logOp(log, 'hidden'),
      text: () => logOp(log, 'text'),
    },
    isVisible: () => Promise.resolve(true),
    text: () => Promise.resolve('hi'),
    attribute: () => Promise.resolve(null),
  };
}

function fakeDriver(
  log: string[]
): Driver & { inventory: () => Promise<Record<string, never>> } {
  const tree = fakeTree(log);
  return {
    kind: 'fake',
    launch: () => Promise.resolve(undefined),
    close: () => Promise.resolve(undefined),
    get: (id) => tree.spawn([id]),
    key: (key) =>
      new Promise<void>((resolve) => {
        log.push(`root key ${key}`);

        resolve();
      }),
    snapshotHtml: () => Promise.resolve('<html></html>'),
    inventory: () => Promise.resolve({}),
  };
}

function recorder(): StepRecorder & { readonly metas: StepMeta[] } {
  const metas: StepMeta[] = [];
  return {
    metas,
    record: async (meta, fn) => {
      metas.push(meta);
      return fn();
    },
  };
}

describe('recordingDriver', () => {
  test('records ops with their selector; reads pass through', async () => {
    const log: string[] = [];
    const rec = recorder();
    const driver = recordingDriver(fakeDriver(log), { recorder: rec });
    await driver.get('modal').get('ok').tap();
    await driver.get('email').input('a@b.c');
    await driver.get('home').expect.visible();
    await driver.key('escape');
    expect(await driver.get('home').isVisible()).toBe(true);
    expect(await driver.get('home').text()).toBe('hi');
    expect(await driver.snapshotHtml()).toBe('<html></html>');
    expect(log).toEqual([
      'tap modal.ok',
      'input a@b.c',
      'visible home',
      'root key escape',
    ]);
    expect(rec.metas.map((m) => [m.kind, m.title, m.selector])).toEqual([
      ['ui', 'tap', 'testId("modal") >> testId("ok")'],
      ['ui', 'input "a@b.c"', 'testId("email")'],
      ['expect', 'expect visible', 'testId("home")'],
      ['ui', 'key escape', 'testId(<empty>)'],
    ]);
  });

  test('forwards explore inventory when present', () => {
    const driver = recordingDriver(fakeDriver([]), { recorder: recorder() });
    expect('inventory' in driver).toBe(true);
  });
});

describe('UiOp', () => {
  test('performUiOp interprets ops', async () => {
    const log: string[] = [];
    const driver = fakeDriver(log);
    await performUiOp(driver, {
      actorId: 'a',
      op: 'tap',
      path: ['x', 'y'],
      extra: {},
    });
    await performUiOp(driver, {
      actorId: 'a',
      op: 'input',
      path: ['f'],
      extra: { text: 'hey' },
    });
    await performUiOp(driver, {
      actorId: 'a',
      op: 'key',
      path: [],
      extra: { key: 'enter' },
    });
    expect(log).toEqual(['tap x.y', 'input hey', 'root key enter']);
  });
});
