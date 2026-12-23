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

type AttemptState = {
  screen: string;
  confirmedSave: boolean;
  readonly taps: string[];
};

const unusedAttemptOperation = (): never => {
  throw new Error('Unexpected driver operation');
};

function isAttemptShown(state: AttemptState, id: string): boolean {
  return requirePresent(
    SCREENS[state.screen],
    `the ${state.screen} screen`
  ).includes(id);
}

function tapAttemptNode(state: AttemptState, id: string): void {
  state.taps.push(id);
  if (!isAttemptShown(state, id))
    throw new Error(`${id} is not on ${state.screen}`);
  if (state.screen === 'solved' && id !== RESULT_CLOSE)
    throw new Error('solid-dom: element is occluded by a modal scrim');
  if (id === Handles.navBack && !state.confirmedSave)
    throw new Error('Leaving an attempt without checking the save');
  state.screen = requirePresent(AFTER_TAP[id], `where ${id} leads`);
}

function attemptNode(state: AttemptState, id: string): DriverNode {
  const shown = (candidate: string): boolean =>
    isAttemptShown(state, candidate);
  return {
    get: unusedAttemptOperation,
    attribute: unusedAttemptOperation,
    tapAt: unusedAttemptOperation,
    drag: unusedAttemptOperation,
    layout: unusedAttemptOperation,
    selectFile: unusedAttemptOperation,
    input: unusedAttemptOperation,
    clear: unusedAttemptOperation,
    key: unusedAttemptOperation,
    scroll: unusedAttemptOperation,
    text: unusedAttemptOperation,
    isVisible: () =>
      new Promise((resolve) => {
        resolve(shown(id));
      }),
    wait: (_state, options) =>
      new Promise<void>((resolve) => {
        if (shown(id) || options?.visibleOr?.some(shown)) {
          resolve();
          return;
        }
        throw new Error(`${id} is not on ${state.screen}`);
      }),
    tap: () =>
      new Promise<void>((resolve) => {
        tapAttemptNode(state, id);
        resolve();
      }),
    expect: {
      visible: () =>
        !shown(id)
          ? Promise.reject(new Error(`${id} is not on ${state.screen}`))
          : Promise.resolve(),
      hidden: () =>
        shown(id)
          ? Promise.reject(new Error(`${id} is still on ${state.screen}`))
          : Promise.resolve(),
      text: (text) =>
        new Promise<void>((resolve) => {
          if (!shown(id) || id !== SAVED[0] || text !== SAVED[1])
            throw new Error(`${id} does not read ${text}`);
          state.confirmedSave = true;
          resolve();
        }),
    },
  };
}

function restoredSolvedAttempt() {
  const state: AttemptState = {
    screen: 'solved',
    confirmedSave: false,
    taps: [],
  };
  const ui: Driver = {
    kind: 'script',
    launch: unusedAttemptOperation,
    close: unusedAttemptOperation,
    key: unusedAttemptOperation,
    snapshotHtml: unusedAttemptOperation,
    get: (id) => attemptNode(state, id),
  };
  return { ui, taps: state.taps };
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
