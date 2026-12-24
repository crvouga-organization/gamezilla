import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import { board, match } from './model-boards';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice waits alone for a five-minute game until her rating range widens and Bob requests the same time control',
  async (w) => start(w, 'A complete general match hands into chess play', match)
);
Then(
  'both players open the same new chess game and their original waits identify that game',
  async (w) => finish(w, 'A complete general match hands into chess play')
);
When(
  'Alice tries an illegal pawn drop, promotes to a knight and draws and clears a personal arrow',
  async (w) =>
    start(
      w,
      'Board gestures, promotion and personal marks stay on their board',
      board
    )
);
Then(
  'the board keeps the knight on a8 and reports only the promotion',
  async (w) =>
    finish(
      w,
      'Board gestures, promotion and personal marks stay on their board'
    )
);
