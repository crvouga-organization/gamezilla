import { expect, test } from 'bun:test';
import { openNumberlinkSpace } from '@libs/runtime-harness-ts/numberlink-journey-navigation';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

type NavigationState = { screen: string };

function isNavigationShown(state: NavigationState, id: string): boolean {
  return (
    (['games', 'restoring-game'].includes(state.screen) &&
      id === Handles.gameMenu('numberlink')) ||
    (['numberlink', 'restoring-choice', 'missing-choice'].includes(
      state.screen
    ) &&
      [Handles.gameChoices, Handles.gameChoice('puzzle-build')].includes(id)) ||
    (state.screen === 'library' &&
      ['content-library', 'content-library-mine'].includes(id))
  );
}

function requireNavigationVisible(state: NavigationState, id: string): void {
  if (!isNavigationShown(state, id))
    throw new Error(`${id} is unavailable on ${state.screen}`);
}

function waitNavigationNode(
  state: NavigationState,
  id: string,
  waitState: Parameters<DriverNode['wait']>[0],
  visibleOr: readonly string[] | undefined
): void {
  if (state.screen === 'loading-library') state.screen = 'library';
  const shown = (candidate: string): boolean =>
    isNavigationShown(state, candidate);
  if (waitState === 'visible' && visibleOr?.some(shown)) return;
  requireNavigationVisible(state, id);
}

function tapNavigationNode(state: NavigationState, id: string): void {
  if (state.screen === 'restoring-choice') {
    state.screen = 'library';
    throw new Error('the element is gone');
  }
  if (state.screen === 'missing-choice') throw new Error('the element is gone');
  requireNavigationVisible(state, id);
  state.screen = state.screen === 'games' ? 'numberlink' : 'library';
}

function navigationDriver(state: NavigationState): Driver {
  const unused = (): never => {
    throw new Error('Unexpected driver operation');
  };
  return {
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
      wait: (waitState, options) =>
        new Promise<void>((resolve) => {
          waitNavigationNode(state, id, waitState, options?.visibleOr);
          resolve();
        }),
      isVisible: () =>
        new Promise((resolve) => {
          resolve(isNavigationShown(state, id));
        }),
      text: unused,
      tap: () =>
        new Promise<void>((resolve) => {
          tapNavigationNode(state, id);
          resolve();
        }),
      expect: {
        visible: () =>
          new Promise<void>((resolve) => {
            requireNavigationVisible(state, id);
            resolve();
          }),
        hidden: unused,
        text: unused,
      },
    }),
  };
}

// regression: numberlink-journey-saved-space-opens-game-menu
// regression: numberlink-journey-checks-before-library-hydration
// regression: content-library-restored-during-game-selection
test.each([
  'games',
  'numberlink',
  'library',
  'loading-library',
  'restoring-game',
  'restoring-choice',
  'missing-choice',
])(
  'a reopened space landing on %s verifies the Numberlink destination',
  async (landing) => {
    const state: NavigationState = { screen: 'previous-attempt' };
    const ui = navigationDriver(state);
    const opening = openNumberlinkSpace(
      {
        openLink: (link) =>
          new Promise<void>((resolve) => {
            expect(link).toBe('/space/saved-numberlink-space');
            state.screen = landing;

            resolve();
          }),
        act: (_name, gestures) =>
          new Promise<void>((resolve) => {
            resolve(gestures(ui));
          }),
      },
      '/space/saved-numberlink-space',
      'build'
    );
    if (landing === 'missing-choice') {
      await expect(opening).rejects.toThrow('the element is gone');
    } else {
      await opening;
      expect(await ui.get('content-library-mine').isVisible()).toBe(true);
    }
  }
);
