import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const SCREENS: Readonly<Record<string, readonly string[]>> = {
  library: ['content-library', 'content-play-packs'],
  choices: ['game-choices', 'game-choice-puzzle-build'],
  mine: [
    'content-library',
    'content-library-mine',
    'content-create-puzzle',
    'content-draft-river-document',
  ],
  builder: [
    'content-author',
    'content-author-stage',
    'content-open-publish',
    'content-draft-save-status',
  ],
  publish: [
    'content-author',
    'content-author-publish',
    'content-publication-status',
    'content-withdraw',
  ],
  confirm: [
    'content-author',
    'content-withdraw-dialog',
    'content-withdraw-confirm',
  ],
  success: [
    'content-author',
    'content-withdraw-dialog',
    'content-withdraw-dismiss',
  ],
};

const LEADS: Readonly<Record<string, string>> = {
  'library:nav-back': 'choices',
  'choices:game-choice-puzzle-build': 'mine',
  'mine:content-draft-river-document': 'builder',
  'mine:nav-back': 'choices',
  'builder:content-open-publish': 'publish',
  'builder:nav-back': 'mine',
  'publish:content-withdraw': 'confirm',
  'publish:nav-back': 'builder',
  'confirm:content-withdraw-confirm': 'success',
  'success:content-withdraw-dismiss': 'publish',
};

const unused = (): never => {
  throw new Error('Unexpected cleanup operation');
};

type CleanupState = {
  screen: string;
  withdrawn: boolean;
  readonly visited: string[];
};

function isCleanupShown(state: CleanupState, id: string): boolean {
  return (
    id === 'nav-back' ||
    (!(state.withdrawn && id === 'content-withdraw') &&
      (SCREENS[state.screen] ?? []).includes(id))
  );
}

function requireCleanupVisible(state: CleanupState, id: string): void {
  if (!isCleanupShown(state, id))
    throw new Error(`${id} unavailable on ${state.screen}`);
}

function cleanupNode(state: CleanupState, id: string): DriverNode {
  const shown = (candidate: string): boolean =>
    isCleanupShown(state, candidate);
  return {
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
        if (options?.visibleOr?.some(shown)) {
          resolve();
          return;
        }
        if (waitState === 'hidden' && !shown(id)) {
          resolve();
          return;
        }
        if (waitState === 'hidden') throw new Error(`${id} is still visible`);
        requireCleanupVisible(state, id);
        resolve();
      }),
    isVisible: () =>
      new Promise((resolve) => {
        resolve(shown(id));
      }),
    text: unused,
    tap: () =>
      new Promise<void>((resolve) => {
        requireCleanupVisible(state, id);
        const next = LEADS[`${state.screen}:${id}`];
        if (next === undefined)
          throw new Error(`${id} leads nowhere from ${state.screen}`);
        if (id === 'content-withdraw-dismiss') state.withdrawn = true;
        state.screen = next;
        state.visited.push(next);
        resolve();
      }),
    expect: {
      visible: () =>
        new Promise<void>((resolve) => {
          requireCleanupVisible(state, id);
          resolve();
        }),
      hidden: unused,
      text: () =>
        new Promise<void>((resolve) => {
          requireCleanupVisible(state, id);
          resolve();
        }),
    },
  };
}

export function cleanupDriver() {
  const state: CleanupState = {
    screen: 'library',
    withdrawn: false,
    visited: [],
  };
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => cleanupNode(state, id),
  };
  return {
    ui,
    withdrawn: () => state.withdrawn,
    visited: () => state.visited,
  };
}
