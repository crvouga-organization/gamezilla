import type { StateExclusions } from './state-coverage';

export const STATE_EXCLUSIONS: StateExclusions = {
  'product/app-shell/app-root-client/src/after-first-screen-idle.tsx':
    'A timer that draws nothing.',
  'product/app-shell/app-root-client/src/app-header-global-menu.tsx':
    'Stands in only while the menu code downloads, which Storybook has already loaded.',
  'product/app-shell/app-root-client/src/opening-route.tsx':
    'Only delays a page while a browser starts cold.',
  'product/games/battleship/battleship-client/src/battleship-board.tsx#BattleshipPreviewWaters':
    'No screen turns the lobby picture on; its regression test draws it.',
  'product/play/game-session-client/src/game-frame-moves-view.tsx#RecordOutline':
    'No game lists its steps ahead today; its regression test draws it.',
  'product/play/game-session-client/src/game-session-test.tsx':
    'A probe for tests, which people never see.',
  'product/profile/profile-client/src/profile-edit.tsx':
    'A route wrapper; its screen has stories.',
  'product/puzzles/puzzle-draft-client/src/content-preview.tsx#ContentPreview':
    'Every game with puzzles draws its own preview instead.',
  'product/app-shell/app-shell-client/src/deferred-live-reporter.tsx':
    'A timer that draws nothing.',
  'product/search/search-client/src/search-screen-view.tsx#SearchResultsBody':
    'Shows only while code downloads, which Storybook has already loaded.',
  'product/spaces/spaces-client/src/space-presence-markers.tsx':
    'Hidden markers for tests, which people never see.',
  'product/spaces/spaces-client/src/spaces-screen.tsx':
    'Shows only while code downloads, which Storybook has already loaded.',
};
