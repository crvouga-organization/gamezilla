import { expect, test } from 'bun:test';
import { confirmSignedIn } from '@libs/runtime-harness-ts/journey-gestures';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

// regression: journey-tab-shell-tapped-under-boot-overlay
test('a relaunched device is not tapped until its boot overlay is gone', async () => {
  let booting = true;
  let tappedWhileBooting = false;
  let accountOpen = false;
  const taps: string[] = [];
  const unused = (): never => {
    throw new Error('unexpected gesture');
  };
  const visible = (id: string) =>
    id === Handles.statusCurrentUser ||
    (id === Handles.bootLoading && booting) ||
    id === Handles.globalMenuAccount ||
    (id === Handles.accountSignOut && accountOpen) ||
    id === Handles.navBack;
  const ui: Driver = {
    kind: 'booting-device',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: () => Promise.resolve(null),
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
      isVisible: () =>
        new Promise((resolve) => {
          resolve(visible(id));
        }),
      tap: async () => {
        if (booting) tappedWhileBooting = true;
        taps.push(id);
        if (id === Handles.globalMenuAccount) accountOpen = true;
        if (id === Handles.navBack) accountOpen = false;
      },
      expect: {
        hidden: async () => {
          if (id === Handles.bootLoading) booting = false;
          if (visible(id)) throw new Error(`${id} visible`);
        },
        text: unused,
        visible: async () => {
          if (!visible(id)) throw new Error(`${id} hidden`);
        },
      },
    }),
  };
  await confirmSignedIn(ui);
  expect(taps).toEqual([Handles.globalMenuAccount, Handles.navBack]);
  expect(accountOpen).toBe(false);
  expect(tappedWhileBooting).toBe(false);
});
