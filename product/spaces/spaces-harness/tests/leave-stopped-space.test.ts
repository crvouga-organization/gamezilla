import { expect, test } from 'bun:test';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { showSpacesTab } from '@product/spaces-harness/space-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { fakeProductHarness } from './fake-product-harness';

const STOPPED: readonly string[] = [
  Handles.spaceStoppedBack,
  Handles.spaceBackToSpaces,
];

const TABS: readonly string[] = [
  Handles.statusCurrentUser,
  Handles.tabSpaces,
  Handles.tabProfile,
  Handles.spaceStart,
];

function stoppedSpaceThatStaysAWhile() {
  let page: 'stopped' | 'leaving' | 'tabs' = 'stopped';
  const pressed: string[] = [];
  const shown = (handle: string): boolean =>
    (page === 'tabs' ? TABS : STOPPED).includes(handle);
  const ui = {
    get: (handle: string) => ({
      isVisible: () => Promise.resolve(shown(handle)),
      tap: () => {
        pressed.push(handle);
        if (page === 'leaving')
          return Promise.reject(new Error(`${handle} is already going away`));
        if (handle === Handles.spaceStoppedBack) page = 'leaving';
        return Promise.resolve();
      },
      expect: {
        visible: () =>
          shown(handle)
            ? Promise.resolve()
            : Promise.reject(new Error(`${handle} is not shown`)),
        hidden: () => {
          if (page === 'leaving') page = 'tabs';
          return Promise.resolve();
        },
      },
    }),
  };
  const s = fakeProductHarness({
    actors: new Map([['bob', { ui }]]),
    session: { waitForIdle: () => Promise.resolve() },
  });
  return { s, pressed };
}

const WAYS_OUT: readonly {
  readonly to: string;
  readonly leave: (s: ProductHarness) => Promise<void>;
  readonly thenPresses: readonly string[];
}[] = [
  {
    to: 'the tabs',
    leave: (s) => Promise.resolve(backToTabs.act(s, 'bob')),
    thenPresses: [],
  },
  {
    to: 'the list of spaces',
    leave: (s) => showSpacesTab(s, 'bob'),
    thenPresses: [Handles.tabSpaces],
  },
];

for (const { to, leave, thenPresses } of WAYS_OUT)
  test(`Bob goes from a stopped space to ${to} with one press, although the page stays for a moment`, async () => {
    const { s, pressed } = stoppedSpaceThatStaysAWhile();
    await leave(s);
    expect(pressed).toEqual([Handles.spaceStoppedBack, ...thenPresses]);
  });
