import { expect } from 'bun:test';
import type { JourneyHost } from '@libs/runtime-harness-ts/journey-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const CLOCK_CHOICE = 'multiplayer-time-control-';

export type AbortView = {
  commands: boolean;
  started: boolean;
  outcome: string;
};

export function abortRefusedVisible(id: string, view: AbortView): boolean {
  if (id === 'multiplayer-game') return true;
  if (id === 'multiplayer-open-commands') return view.outcome === 'ongoing';
  if (id === 'multiplayer-abort') return view.commands && !view.started;
  if (id === 'multiplayer-resign') return view.commands && view.started;
  if (id === 'multiplayer-dismiss') return view.outcome !== 'ongoing';
  return false;
}

export function unfinishedSetupHost(
  clock: { elapsed: number },
  act: JourneyHost['act']
): JourneyHost {
  return {
    runId: 'recovery-setup',
    now: () =>
      new Promise((resolve) => {
        resolve(clock.elapsed);
      }),
    elapse: (milliseconds) =>
      new Promise<void>((resolve) => {
        clock.elapsed += milliseconds;
        resolve();
      }),
    browser: null,
    showsPuzzleAnswers: false,
    open: () => Promise.resolve(),
    openAndChooseSettings: () =>
      Promise.reject(new Error('Unexpected app opening')),
    reopenEachScreen: () =>
      Promise.reject(new Error('Unexpected screen opening')),
    openPeer: () => Promise.resolve(),
    peerDevice: {
      spaceLink: () => Promise.resolve(''),
      reopen: () => Promise.resolve(),
      offline: () => Promise.resolve(),
      online: () => Promise.resolve(),
      anotherSignedInDevice: () => Promise.resolve(),
    },
    act,
    actAsGuest: act,
    copiedSpaceLink: loadingUnused,
    guestMember: loadingUnused,
    spaceLink: () => Promise.resolve(''),
    openLink: () => Promise.resolve(),
    openGuest: () => Promise.resolve(),
    offline: () => Promise.resolve(),
    online: () => Promise.resolve(),
    reopen: () => Promise.resolve(),
    defer: () => undefined,
    settle: () => undefined,
  };
}

type LoadingState = {
  ongoing: boolean;
  commands: boolean;
  hub: boolean;
  selected: string;
  readonly taps: string[];
};

const loadingUnused = (): never => {
  throw new Error('unexpected gesture');
};

function loadingAlwaysVisible(id: string): boolean {
  return (
    id === Handles.statusCurrentUser ||
    id === 'multiplayer-game' ||
    id === 'multiplayer-access-denial'
  );
}

function loadingVisible(state: LoadingState, id: string): boolean {
  if (loadingAlwaysVisible(id)) return true;
  if (id === 'multiplayer-dismiss') return !state.ongoing;
  if (id === 'multiplayer-open-commands') return state.ongoing;
  if (id === 'multiplayer-abort') return state.ongoing && state.commands;
  if (id === Handles.navBack) return !state.ongoing && !state.hub;
  if (id === 'multiplayer-find') return state.hub;
  return false;
}

function loadingTap(state: LoadingState, id: string): void {
  state.taps.push(id);
  if (id === 'multiplayer-open-commands') state.commands = true;
  if (id === Handles.navBack) state.hub = true;
  if (id === 'multiplayer-confirm') {
    state.ongoing = false;
    state.commands = false;
  }
}

function loadingKey(state: LoadingState, id: string, key: string): void {
  expect(key).toBe('enter');
  if (state.ongoing)
    throw new Error('the previous game still owns the account');
  state.selected = id.slice(CLOCK_CHOICE.length).replace('-', '+');
  state.taps.push(id);
}

function loadingWait(
  state: LoadingState,
  id: string,
  waitState: Parameters<DriverNode['wait']>[0],
  visibleOr: readonly string[] | undefined
): void {
  if (waitState === 'enabled') {
    expect(['multiplayer-find', 'multiplayer-stop']).toContain(id);
    return;
  }
  expect(waitState).toBe('visible');
  if (id === 'multiplayer-dismiss') return;
  expect(
    [id, ...(visibleOr ?? [])].some((candidate) =>
      loadingVisible(state, candidate)
    )
  ).toBe(true);
  expect(state.hub || !state.ongoing).toBe(true);
}

function loadingNode(state: LoadingState, id: string): DriverNode {
  return {
    get: loadingUnused,
    attribute: (name) =>
      new Promise((resolve) => {
        if (name === 'aria-pressed') {
          resolve(
            String(id === CLOCK_CHOICE + state.selected.replace('+', '-'))
          );
          return;
        }
        resolve(state.ongoing ? 'ongoing' : null);
      }),
    tapAt: loadingUnused,
    drag: loadingUnused,
    layout: loadingUnused,
    selectFile: loadingUnused,
    input: loadingUnused,
    clear: loadingUnused,
    key: (key) =>
      new Promise<void>((resolve) => {
        loadingKey(state, id, key);
        resolve();
      }),
    scroll: loadingUnused,
    wait: (waitState, options) =>
      new Promise<void>((resolve) => {
        loadingWait(state, id, waitState, options?.visibleOr);
        resolve();
      }),
    text: loadingUnused,
    isVisible: () =>
      new Promise((resolve) => {
        resolve(loadingVisible(state, id));
      }),
    tap: () =>
      new Promise<void>((resolve) => {
        loadingTap(state, id);
        resolve();
      }),
    expect: {
      hidden: () => Promise.resolve(),
      text: loadingUnused,
      visible: () => {
        if (id === 'multiplayer-waiting') state.taps.push('waiting-row-shown');
        return Promise.resolve();
      },
    },
  };
}

export function loadingScreen(leftover = false): {
  ui: Driver;
  taps: string[];
} {
  const state: LoadingState = {
    ongoing: leftover,
    commands: false,
    hub: false,
    selected: '2+1',
    taps: [],
  };
  const ui: Driver = {
    kind: 'loading-permission',
    launch: loadingUnused,
    close: loadingUnused,
    key: loadingUnused,
    snapshotHtml: () => Promise.resolve(''),
    get: (id) => loadingNode(state, id),
  };
  return { ui, taps: state.taps };
}

export function matchedDuringStop(ongoing: boolean, matched: boolean) {
  const { ui, taps } = loadingScreen(ongoing);
  const get = ui.get.bind(ui);
  let searching = true;
  ui.get = (id) => {
    const node = get(id);
    return {
      ...node,
      isVisible: () =>
        new Promise((resolve) => {
          resolve(
            id === 'multiplayer-stop'
              ? searching
              : id === 'multiplayer-game'
                ? matched
                : node.isVisible()
          );
        }),
      tap: async (options) => {
        if (id === 'multiplayer-stop') {
          searching = false;
          throw new Error('the search control disappeared');
        }
        await node.tap(options);
      },
    };
  };
  return Promise.resolve({ ui, taps });
}
