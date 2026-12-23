import type { StateExclusions } from './state-coverage';

export const STATE_EXCLUSIONS: StateExclusions = {
  'product/app-client/src/after-first-screen-idle.tsx':
    'A timer that draws nothing.',
  'product/app-client/src/app-header-global-menu.tsx':
    'Stands in only while the menu code downloads, which Storybook has already loaded.',
  'product/app-client/src/opening-route.tsx':
    'Only delays a page while a browser starts cold.',
  'product/battleship-client/src/battleship-board.tsx#BattleshipPreviewWaters':
    'No screen turns the lobby picture on; its regression test draws it.',
  'product/game-session-client/src/game-frame-moves-view.tsx#RecordOutline':
    'No game lists its steps ahead today; its regression test draws it.',
  'product/game-session-client/src/game-session-test.tsx':
    'A probe for tests, which people never see.',
  'product/profile-client/src/profile-edit.tsx':
    'A route wrapper; its screen has stories.',
  'product/puzzle-draft-client/src/content-preview.tsx#ContentPreview':
    'Every game with puzzles draws its own preview instead.',
  'product/runtime-client/src/deferred-live-reporter.tsx':
    'A timer that draws nothing.',
  'product/search-client/src/search-screen-view.tsx#SearchResultsBody':
    'Shows only while code downloads, which Storybook has already loaded.',
  'product/spaces-client/src/space-presence-markers.tsx':
    'Hidden markers for tests, which people never see.',
  'product/spaces-client/src/spaces-screen.tsx':
    'Shows only while code downloads, which Storybook has already loaded.',
};
