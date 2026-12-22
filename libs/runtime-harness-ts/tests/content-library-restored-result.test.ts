import { expect, test } from 'bun:test';
import { openContentLibrary } from '@libs/runtime-harness-ts/content-library-navigation';
import { requirePresent } from '@libs/runtime-harness-ts/present-value';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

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
  await openContentLibrary(fixture.ui, 'numberlink', 'history');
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
  await openContentLibrary(fixture.ui, 'sokoban', 'history');
  expect(fixture.taps).toEqual(['space-use-this-device']);
  expect(await fixture.ui.get('content-library-history').isVisible()).toBe(
    true
  );
});

test('opening a content library on a following device watching an attempt waits for control takeover before navigating', async () => {
  let screen: 'watching-no-bar' | 'watching' | 'play' = 'watching-no-bar';
  const taps: string[] = [];
  const screens: Record<typeof screen, readonly string[]> = {
    'watching-no-bar': ['content-attempt', 'content-attempt-watching'],
    watching: [
      'content-attempt',
      'content-attempt-watching',
      'space-use-this-device',
    ],
    play: ['content-library', 'content-play-packs', Handles.navBack],
  };
  const unused = (): never => {
    throw new Error('Unexpected driver operation');
  };
  const shown = (id: string): boolean => screens[screen].includes(id);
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
        if (id === 'space-use-this-device' && screen === 'watching-no-bar') {
          screen = 'watching';
        }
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
  await openContentLibrary(ui, 'numberlink', 'play');
  expect(taps).toEqual(['space-use-this-device']);
  expect(await ui.get('content-play-packs').isVisible()).toBe(true);
});
