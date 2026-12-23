import { expect, test } from 'bun:test';
import { confirmSignedIn } from '@libs/runtime-harness-ts/journey-gestures';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

function bootExpect(
  id: string,
  visible: (target: string) => boolean,
  onBootOverlayHidden: () => void,
  unused: () => never
): DriverNode['expect'] {
  return {
    hidden: () => {
      if (id === Handles.bootLoading) onBootOverlayHidden();
      if (visible(id)) return Promise.reject(new Error(`${id} visible`));
      return Promise.resolve();
    },
    text: unused,
    visible: () =>
      !visible(id)
        ? Promise.reject(new Error(`${id} hidden`))
        : Promise.resolve(),
  };
}

function createBootDriver() {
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
      isVisible: () => Promise.resolve(visible(id)),
      tap: () => {
        if (booting) tappedWhileBooting = true;
        taps.push(id);
        if (id === Handles.globalMenuAccount) accountOpen = true;
        if (id === Handles.navBack) accountOpen = false;
        return Promise.resolve();
      },
      expect: bootExpect(
        id,
        visible,
        () => {
          booting = false;
        },
        unused
      ),
    }),
  };
  return {
    ui,
    taps,
    state: () => ({ accountOpen, tappedWhileBooting }),
  };
}

// regression: journey-tab-shell-tapped-under-boot-overlay
test('a relaunched device is not tapped until its boot overlay is gone', async () => {
  const boot = createBootDriver();
  await confirmSignedIn(boot.ui);
  expect(boot.taps).toEqual([Handles.globalMenuAccount, Handles.navBack]);
  expect(boot.state()).toEqual({
    accountOpen: false,
    tappedWhileBooting: false,
  });
});
