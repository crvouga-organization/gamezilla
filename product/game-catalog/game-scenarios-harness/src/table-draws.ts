import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { Table } from './table';
import { currentGame } from './table';
import { mustAccept, mustRefuse, PROVEN, tableInvariant } from './table-claim';

function drawOffersHold(table: Table): void {
  mustRefuse(table, ['draw']);
  mustAccept(table, ['draw']);
  for (const { text, expected, shown } of table.drawAnswers)
    if (shown !== expected)
      throw new BrokenContract(
        'a word about a draw does not lead where the rules say',
        `after ${text} the game is ${shown} instead of ${expected}`
      );
  const { status, drawOfferedBy } = currentGame(table.state);
  const offered = table.drawTalk.from ?? '';
  if (status === 'active' && drawOfferedBy !== offered)
    throw new BrokenContract(
      'the draw on offer is not the one the rules give',
      `it is offered by "${drawOfferedBy}" instead of "${offered}"`
    );
}

export const DRAW_INVARIANT = tableInvariant({
  ...PROVEN,
  severity: 'high',
  id: 'game.draw-offers-follow-the-rules',
  contract:
    'Somebody seated may offer a draw, only the others answer it, a move clears it, and whoever was declined offers again only after their next move.',
  basis: 'product/play/specs/game-session-draw-offers.feature',
  evidence:
    'who said what and the answer, or the offer shown and the one the rules give',
  check: drawOffersHold,
});
