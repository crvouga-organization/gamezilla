import type { StateExclusions } from './state-coverage';

export const STATE_EXCLUSIONS: StateExclusions = {
  'libs/app-root-client-ts/src/after-first-screen-idle.tsx':
    'A timer that draws nothing.',
  'libs/app-root-client-ts/src/app-header-global-menu.tsx':
    'Stands in only while the menu code downloads, which Storybook has already loaded.',
  'libs/app-root-client-ts/src/opening-route.tsx':
    'Only delays a page while a browser starts cold.',
  'libs/battleship-client-ts/src/battleship-board.tsx#BattleshipPreviewWaters':
    'No screen turns the lobby picture on; its regression test draws it.',
  'libs/game-session-client-ts/src/game-frame-moves-view.tsx#RecordOutline':
    'No game lists its steps ahead today; its regression test draws it.',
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
  'libs/spaces-client-ts/src/space-presence-markers.tsx':
    'Hidden markers for tests, which people never see.',
  'libs/spaces-client-ts/src/spaces-screen.tsx':
    'Shows only while code downloads, which Storybook has already loaded.',
};
