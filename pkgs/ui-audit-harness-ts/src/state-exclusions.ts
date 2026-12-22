import type { StateExclusions } from './state-coverage';

export const STATE_EXCLUSIONS: StateExclusions = {
  'libs/battleship-client-ts/src/battleship-board.tsx#BattleshipPreviewWaters':
    'No screen turns the lobby picture on; its regression test draws it.',
  'libs/game-session-client-ts/src/game-session-test.tsx':
    'A probe for tests, which people never see.',
  'libs/profile-client-ts/src/profile-edit.tsx':
    'A route wrapper; its screen has stories.',
  'libs/puzzle-draft-client-ts/src/content-preview.tsx#ContentPreview':
    'Every game with puzzles draws its own preview instead.',
  'libs/runtime-client-ts/src/deferred-live-reporter.tsx':
    'A timer that draws nothing.',
  'libs/search-client-ts/src/search-screen-view.tsx#SearchResultsBody':
    'Shows only while code downloads, which Storybook has already loaded.',
};
