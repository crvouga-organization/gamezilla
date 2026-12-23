import { expect, test } from 'bun:test';
import { drawNumberlinkJourneyRow } from '@libs/numberlink-harness-ts/numberlink-journey-board';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const unused = (): never => {
  throw new Error('Unexpected driver operation');
};

const unusedNodeOps = {
  tap: unused,
  tapAt: unused,
  drag: unused,
  layout: unused,
  selectFile: unused,
  input: unused,
  clear: unused,
  scroll: unused,
  text: unused,
  isVisible: unused,
};

function openingPlaytest(appears: boolean) {
  let screen = 'editor';
  const keys: string[] = [];
  const labelReads: string[] = [];
  const saved: string[] = [];
  const common = (path: string[]) => ({
    ...unusedNodeOps,
    attribute: (name: string) => {
      if (name !== 'aria-label' || !path.includes('content-attempt'))
        return unused();
      labelReads.push(`${screen}:${path.at(-1)}`);
      return Promise.resolve(keys.length === 4 ? 'connected' : 'empty');
    },
    wait: () => {
      if (path.includes('content-attempt')) {
        if (!appears) return Promise.reject(new Error('Playtest did not open'));
        screen = 'player';
      }
      return Promise.resolve();
    },
    key: (key: string) =>
      new Promise<void>((resolve) => {
        keys.push(`${screen}:${path.at(-1)}:${key}`);

        resolve();
      }),
    expect: {
      visible: unused,
      hidden: unused,
      text: () =>
        new Promise<void>((resolve) => {
          saved.push(screen);

          resolve();
        }),
    },
  });
  const cell = (path: string[]): DriverNode => ({
    ...common(path),
    get: unused,
  });
  const board = (path: string[]): DriverNode => ({
    ...common(path),
    get: (id) => cell([...path, id]),
  });
  const attempt = (path: string[]): DriverNode => ({
    ...common(path),
    get: (id) => board([...path, id]),
  });
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => attempt([id]),
  };
  return { ui, keys, labelReads, saved };
}

// regression: numberlink-playtest-keys-reach-editor-before-navigation
test('Numberlink drawing waits for the playtest instead of using the departing editor cells', async () => {
  const fixture = openingPlaytest(true);
  await drawNumberlinkJourneyRow({ ui: fixture.ui, timeoutMs: 20_000 }, 0);
  expect(fixture.keys).toEqual([
    'player:numberlink-board-cell-0:enter',
    'player:numberlink-board-cell-0:arrowRight',
    'player:numberlink-board-cell-1:arrowRight',
    'player:numberlink-board-cell-2:enter',
  ]);
  expect(fixture.labelReads).toEqual(['player:numberlink-board-cell-1']);
  expect(fixture.saved).toEqual(['player']);
});

test('Numberlink drawing sends no keys if the playtest never replaces the editor', async () => {
  const fixture = openingPlaytest(false);
  await expect(
    drawNumberlinkJourneyRow({ ui: fixture.ui, timeoutMs: 20_000 }, 0)
  ).rejects.toThrow('Playtest did not open');
  expect(fixture.keys).toEqual([]);
  expect(fixture.saved).toEqual([]);
});
