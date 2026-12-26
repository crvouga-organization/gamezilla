import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { openPuzzlePacksLibrary } from '@product/app-shell-harness/puzzle-packs-library-navigation';
import { Handles } from '@product/test-ids-shared/handles';

const RESULT_CLOSE = 'game-result-close';
const SAVED: readonly [string, string] = [
  'content-position-save-status',
  'Progress saved on this device.',
];

const ATTEMPT = [
  'content-attempt',
  SAVED[0],
  'content-open-progress',
  Handles.navBack,
];
const SCREENS: Record<string, readonly string[]> = {
  solved: [...ATTEMPT, RESULT_CLOSE],
  attempt: ATTEMPT,
  choices: [Handles.gameChoices, Handles.gameChoice('puzzle-history')],
  history: ['content-library', 'content-library-history', Handles.navBack],
};

const AFTER_TAP: Record<string, string> = {
  [RESULT_CLOSE]: 'attempt',
  [Handles.navBack]: 'choices',
  [Handles.gameChoice('puzzle-history')]: 'history',
};

function restoredSolvedAttempt() {
  let screen = 'solved';
  let confirmedSave = false;
  const taps: string[] = [];
  const unused = (): never => {
    throw new Error('Unexpected driver operation');
  };
  const shown = (id: string): boolean =>
    requirePresent(SCREENS[screen], `the ${screen} screen`).includes(id);
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: unused,
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      text: unused,
      isVisible: async () => shown(id),
      wait: async (_state, options) => {
        if (shown(id) || options?.visibleOr?.some(shown)) return;
        throw new Error(`${id} is not on ${screen}`);
      },
      tap: async () => {
        taps.push(id);
        if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        if (screen === 'solved' && id !== RESULT_CLOSE)
          throw new Error('solid-dom: element is occluded by a modal scrim');
        if (id === Handles.navBack && !confirmedSave)
          throw new Error('Leaving an attempt without checking the save');
        screen = requirePresent(AFTER_TAP[id], `where ${id} leads`);
      },
      expect: {
        visible: async () => {
          if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        },
        hidden: async () => {
          if (shown(id)) throw new Error(`${id} is still on ${screen}`);
        },
        text: async (text) => {
          if (!shown(id) || id !== SAVED[0] || text !== SAVED[1])
            throw new Error(`${id} does not read ${String(text)}`);
          confirmedSave = true;
        },
      },
    }),
  };
  return { ui, taps };
}

// regression: content-library-restored-solved-attempt-result-dialog
test('a reopened space restored on a solved attempt closes the result before going back to the library', async () => {
  const fixture = restoredSolvedAttempt();
  await openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'history');
  expect(fixture.taps).toEqual([
    RESULT_CLOSE,
    Handles.navBack,
    Handles.gameChoice('puzzle-history'),
  ]);
  expect(await fixture.ui.get('content-library-history').isVisible()).toBe(
    true
  );
});

function waitingForHostDevice() {
  const screens: Record<string, readonly string[]> = {
    waiting: ['content-waiting-for-host', 'space-use-this-device'],
    history: ['content-library', 'content-library-history', Handles.navBack],
  };
  let screen = 'waiting';
  const taps: string[] = [];
  const unused = (): never => {
    throw new Error('Unexpected driver operation');
  };
  const shown = (id: string): boolean =>
    requirePresent(screens[screen], `the ${screen} screen`).includes(id);
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: unused,
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      text: unused,
      isVisible: async () => shown(id),
      wait: async (state, options) => {
        if (state === 'hidden') {
          if (!shown(id)) return;
          throw new Error(`${id} is still visible on ${screen}`);
        }
        if (shown(id) || options?.visibleOr?.some(shown)) return;
        throw new Error(`${id} is not on ${screen}`);
      },
      tap: async () => {
        taps.push(id);
        if (id === 'space-use-this-device' && screen === 'waiting') {
          screen = 'history';
          return;
        }
        throw new Error(`Unexpected tap ${id} on ${screen}`);
      },
      expect: {
        visible: async () => {
          if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        },
        hidden: async () => {
          if (shown(id)) throw new Error(`${id} is still on ${screen}`);
        },
        text: unused,
      },
    }),
  };
  return { ui, taps };
}

test('opening a content library on a following device waits for control takeover when content-waiting-for-host is shown', async () => {
  const fixture = waitingForHostDevice();
  await openPuzzlePacksLibrary(fixture.ui, 'sokoban', 'history');
  expect(fixture.taps).toEqual(['space-use-this-device']);
  expect(await fixture.ui.get('content-library-history').isVisible()).toBe(
    true
  );
});

type WatchingScreen = 'watching-no-bar' | 'watching' | 'play';

const WATCHING_SCREENS: Record<WatchingScreen, readonly string[]> = {
  'watching-no-bar': ['content-attempt', 'content-attempt-watching'],
  watching: [
    'content-attempt',
    'content-attempt-watching',
    'space-use-this-device',
  ],
  play: ['content-library', 'content-play-packs', Handles.navBack],
};

function watchingAttemptDevice() {
  let screen: WatchingScreen = 'watching-no-bar';
  const taps: string[] = [];
  const unused = (): never => {
    throw new Error('Unexpected driver operation');
  };
  const shown = (id: string): boolean => WATCHING_SCREENS[screen].includes(id);
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
      get: unused,
      attribute: unused,
      tapAt: unused,
      drag: unused,
      layout: unused,
      selectFile: unused,
      input: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      text: unused,
      isVisible: async () => shown(id),
      wait: async (state, options) => {
        if (id === 'space-use-this-device' && screen === 'watching-no-bar')
          screen = 'watching';
        if (state === 'hidden') {
          if (!shown(id)) return;
          throw new Error(`${id} is still visible on ${screen}`);
        }
        if (shown(id) || options?.visibleOr?.some(shown)) return;
        throw new Error(`${id} is not on ${screen}`);
      },
      tap: async () => {
        taps.push(id);
        if (id === 'space-use-this-device' && screen === 'watching') {
          screen = 'play';
          return;
        }
        throw new Error(`Unexpected tap ${id} on ${screen}`);
      },
      expect: {
        visible: async () => {
          if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        },
        hidden: async () => {
          if (shown(id)) throw new Error(`${id} is still on ${screen}`);
        },
        text: unused,
      },
    }),
  };
  return { ui, taps };
}

test('opening a content library on a following device watching an attempt waits for control takeover before navigating', async () => {
  const fixture = watchingAttemptDevice();
  await openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'play');
  expect(fixture.taps).toEqual(['space-use-this-device']);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

type HostFollowingScreen =
  | 'solved-no-bar'
  | 'attempt-no-bar'
  | 'solved-delayed-dialog'
  | 'attempt-following'
  | 'attempt-controlling'
  | 'choices'
  | 'play';

const HOST_FOLLOWING_SCREENS: Record<HostFollowingScreen, readonly string[]> = {
  'solved-no-bar': ['content-attempt', RESULT_CLOSE],
  'attempt-no-bar': ['content-attempt'],
  'solved-delayed-dialog': ['content-attempt', RESULT_CLOSE],
  'attempt-following': ['content-attempt', 'space-use-this-device'],
  'attempt-controlling': ATTEMPT,
  choices: [Handles.gameChoices, Handles.gameChoice('puzzle-library')],
  play: ['content-library', 'content-play-packs', Handles.navBack],
};

const HOST_FOLLOWING_TRANSITIONS: Record<string, HostFollowingScreen> = {
  [`solved-no-bar:${RESULT_CLOSE}`]: 'attempt-no-bar',
  [`solved-delayed-dialog:${RESULT_CLOSE}`]: 'attempt-following',
  'attempt-following:space-use-this-device': 'attempt-controlling',
  [`attempt-controlling:${Handles.navBack}`]: 'choices',
  [`choices:${Handles.gameChoice('puzzle-library')}`]: 'play',
};

type HostFollowingState = {
  screen: HostFollowingScreen;
  confirmedSave: boolean;
  readonly delayedDialog: boolean;
  readonly taps: string[];
};

const unusedHostOp = (): never => {
  throw new Error('Unexpected driver operation');
};

function hostFollowingExpect(
  id: string,
  state: HostFollowingState,
  shown: () => boolean
): DriverNode['expect'] {
  return {
    visible: async () => {
      if (!shown()) throw new Error(`${id} is not on ${state.screen}`);
    },
    hidden: async () => {
      if (shown()) throw new Error(`${id} is still on ${state.screen}`);
    },
    text: async (text) => {
      if (!shown() || id !== SAVED[0] || text !== SAVED[1])
        throw new Error(`${id} does not read ${String(text)}`);
      state.confirmedSave = true;
    },
  };
}

function hostFollowingNode(id: string, state: HostFollowingState): DriverNode {
  const shown = (): boolean =>
    HOST_FOLLOWING_SCREENS[state.screen].includes(id);
  return {
    get: unusedHostOp,
    attribute: unusedHostOp,
    tapAt: unusedHostOp,
    drag: unusedHostOp,
    layout: unusedHostOp,
    selectFile: unusedHostOp,
    input: unusedHostOp,
    clear: unusedHostOp,
    key: unusedHostOp,
    scroll: unusedHostOp,
    text: unusedHostOp,
    isVisible: async () => shown(),
    wait: async (waitState, options) => {
      if (id === 'space-use-this-device' && state.screen === 'attempt-no-bar') {
        state.screen = state.delayedDialog
          ? 'solved-delayed-dialog'
          : 'attempt-following';
      }
      if (waitState === 'hidden') {
        if (!shown()) return;
        throw new Error(`${id} is still visible on ${state.screen}`);
      }
      const others = HOST_FOLLOWING_SCREENS[state.screen];
      if (
        shown() ||
        options?.visibleOr?.some((other) => others.includes(other))
      )
        return;
      throw new Error(`${id} is not on ${state.screen}`);
    },
    tap: async () => {
      state.taps.push(id);
      if (id === Handles.navBack && !state.confirmedSave)
        throw new Error('Leaving an attempt without checking the save');
      const next = HOST_FOLLOWING_TRANSITIONS[`${state.screen}:${id}`];
      if (next === undefined)
        throw new Error(`Unexpected tap ${id} on ${state.screen}`);
      state.screen = next;
    },
    expect: hostFollowingExpect(id, state, shown),
  };
}

function hostFollowingSolvedAttemptDevice(
  initial: 'solved-no-bar' | 'attempt-no-bar' = 'solved-no-bar',
  delayedDialog = false
) {
  const state: HostFollowingState = {
    screen: initial,
    confirmedSave: false,
    delayedDialog,
    taps: [],
  };
  const ui: Driver = {
    kind: 'script',
    launch: unusedHostOp,
    close: unusedHostOp,
    key: unusedHostOp,
    snapshotHtml: unusedHostOp,
    get: (id) => hostFollowingNode(id, state),
  };
  return { ui, taps: state.taps };
}

test('opening a content library on the host second device restoring a solved attempt dismisses the modal dialog so control takeover can appear', async () => {
  const fixture = hostFollowingSolvedAttemptDevice('solved-no-bar');
  await openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'play');
  expect(fixture.taps).toEqual([
    RESULT_CLOSE,
    'space-use-this-device',
    Handles.navBack,
    Handles.gameChoice('puzzle-library'),
  ]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('opening a content library on a following device dismisses a delayed solved dialog that opens while waiting for control takeover', async () => {
  const fixture = hostFollowingSolvedAttemptDevice('attempt-no-bar', true);
  await openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'play');
  expect(fixture.taps).toEqual([
    RESULT_CLOSE,
    'space-use-this-device',
    Handles.navBack,
    Handles.gameChoice('puzzle-library'),
  ]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});
