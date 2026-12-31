import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { playedPosition } from './play-controls';
import { shownPlay } from './sokoban-play';
import { screensOf } from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

export const SAVED_SOKOBAN: SystemInvariant<SokobanHarness> = {
  id: 'sokoban.saved-counters-agree-with-the-board',
  contract:
    'Once progress is saved, the visible moves and pushes agree with the saved position and each push counts as one move.',
  basis:
    'product/games/sokoban/specs/move-and-push.feature and product/games/sokoban/specs/undo-and-redo-moves.feature',
  evidence:
    'the attempt id, its saved position and the move and push counters on the board',
  scope: 'each open, saved Sokoban board',
  domain: 'ui',
  guarantee: 'safety',
  timing: 'step',
  needs: [],
  severity: 'high',
  trust: 'proven',
  check: async ({ surface: s }) => {
    for (const device of s.clients.keys()) {
      const play = screensOf(s, device).play;
      if (
        !play ||
        play.view.queryByTestId('content-position-save-status')?.textContent !==
          'Progress saved on this device.'
      )
        continue;
      const saved = await playedPosition(s, device);
      const shown = shownPlay(s, device);
      if (
        saved === null ||
        shown.moves !== saved.position.moves ||
        shown.pushes !== saved.position.pushes ||
        shown.pushes > shown.moves
      )
        throw new BrokenContract(
          'Saved progress disagrees with the board',
          JSON.stringify({ attempt: play.attemptId, saved, shown })
        );
    }
  },
};
