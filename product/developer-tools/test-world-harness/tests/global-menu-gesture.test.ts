import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import { unwired, unwiredDriver, unwiredDriverNode } from './unwired-driver';

// regression: global-menu-late-open-backdrop
test('waits for Account when its open menu arrives after the visibility read', async () => {
  const taps: string[] = [];
  const waits: string[] = [];
  const unused = (): never => {
    throw new Error('Unexpected gesture');
  };
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: async (name) => (name === 'aria-expanded' ? 'true' : null),
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      wait: unused,
      isVisible: async () => false,
      text: unused,
      tap: async () => {
        taps.push(id);
        throw new Error('Open menu backdrop covers the avatar');
      },
      expect: {
        visible: async () => {
          waits.push(id);
        },
        hidden: unused,
        text: unused,
      },
    }),
  };
  await openGlobalMenu(ui, Handles.globalMenuAccount, 20_000);
  expect(taps).toEqual([]);
  expect(waits).toEqual([Handles.globalMenuAccount]);
});

// regression: global-menu-tap-hits-boot-remount
test('taps the avatar again once a boot remount under the first tap has finished', async () => {
  let booting = false;
  let menuOpen = false;
  let avatarTaps = 0;
  const unused = (): never => {
    throw new Error('Unexpected gesture');
  };
  const visible = (id: string): boolean =>
    (id === Handles.bootLoading && booting) ||
    (id === Handles.globalMenuAccount && menuOpen);
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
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
      isVisible: async () => visible(id),
      text: unused,
      tap: async () => {
        if (id !== Handles.statusCurrentUser) throw new Error(`tap ${id}`);
        avatarTaps += 1;
        if (avatarTaps === 1) {
          booting = true;
          throw new Error('trusted click missed; hit boot-loading');
        }
        menuOpen = true;
      },
      expect: {
        visible: async () => {
          if (!visible(id)) throw new Error(`${id} hidden`);
        },
        hidden: async () => {
          if (id === Handles.bootLoading) booting = false;
        },
        text: unused,
      },
    }),
  };
  await openGlobalMenu(ui, Handles.globalMenuAccount, 20_000);
  expect(avatarTaps).toBe(2);
  expect(menuOpen).toBe(true);
});

function delayedMenu(remount = false) {
  const taps: string[] = [];
  const timeoutMs = 20_000;
  let booting = false;
  let pending = false;
  let expanded = false;
  const visible = (id: string) =>
    id === Handles.statusCurrentUser ||
    (id === Handles.bootLoading && booting) ||
    (id === Handles.globalMenuAccount && expanded);
  const ui = unwiredDriver({
    get: (id) =>
      unwiredDriverNode({
        attribute: async (name) =>
          name === 'aria-expanded' ? String(expanded) : null,
        isVisible: async () => visible(id),
        tap: async () => {
          taps.push(id);
          if (booting) throw new Error('Boot overlay blocked the press');
          if (pending) {
            expanded = true;
            throw new Error('The replacement trigger is behind the open menu');
          }
          pending = true;
          booting = remount && taps.length === 1;
        },
        expect: {
          visible: async (options) => {
            if (booting || options?.timeoutMs !== timeoutMs)
              throw new Error('The menu is still opening');
            expanded = pending;
            if (!visible(id)) throw new Error(`Missing menu item ${id}`);
          },
          hidden: async () => {
            if (id !== Handles.bootLoading || !booting) unwired();
            pending = false;
            booting = false;
          },
          text: unwired,
        },
      }),
  });
  return { ui, taps, timeoutMs };
}

test('a delivered first press waits for Account through a late trigger replacement', async () => {
  const { ui, taps, timeoutMs } = delayedMenu();
  await openGlobalMenu(ui, Handles.globalMenuAccount, timeoutMs);
  expect(taps).toEqual([Handles.statusCurrentUser]);
  expect(await ui.get(Handles.globalMenuAccount).isVisible()).toBe(true);
});

test('a boot remount after a delivered press clears before reopening the menu', async () => {
  const { ui, taps, timeoutMs } = delayedMenu(true);
  await openGlobalMenu(ui, Handles.globalMenuAccount, timeoutMs);
  expect(taps).toEqual([Handles.statusCurrentUser, Handles.statusCurrentUser]);
  expect(await ui.get(Handles.globalMenuAccount).isVisible()).toBe(true);
});

test('an absent offer still fails even when Account has appeared', async () => {
  const { ui, taps, timeoutMs } = delayedMenu();
  await expect(
    openGlobalMenu(ui, Handles.globalMenuOffer, timeoutMs)
  ).rejects.toThrow(`Missing menu item ${Handles.globalMenuOffer}`);
  expect(await ui.get(Handles.globalMenuAccount).isVisible()).toBe(true);
  expect(taps).toEqual([Handles.statusCurrentUser]);
});
