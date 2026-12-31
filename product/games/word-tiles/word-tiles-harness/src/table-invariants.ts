import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { decodeHidden } from '@product/word-tiles-shared/word-tiles-hidden';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  puzzleProgress,
  readPuzzle,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { BLANK, tileSymbol } from '@product/word-tiles-shared/word-tiles-tiles';
import type { WordTilesTable } from './seating';
import { challengeSolved } from './table-reads';

function checkTable(s: WordTilesTable): void {
  const position = decodePosition(s.position);
  const hidden = position && decodeHidden(s.hidden, position.seats);
  if (!position || !hidden)
    throw new BrokenContract(
      'The table lost a tile or became unreadable',
      s.position
    );
  if (
    position.bag !== hidden.bag.length ||
    position.racks.some((count, i) => count !== hidden.racks[i]?.length)
  )
    throw new BrokenContract(
      'Public tile counts disagree with the deal',
      s.position
    );
  const shown = [...position.board.replaceAll('.', '').replace(/[a-z]/g, BLANK)]
    .sort()
    .join('');
  const played = hidden.board.map(tileSymbol).sort().join('');
  if (shown !== played)
    throw new BrokenContract(
      'The board shows different tiles than were played',
      JSON.stringify({ shown, played })
    );
}

function checkChallenge(s: WordTilesTable): void {
  if (!s.challenge) return;
  const puzzle = readPuzzle(s.challenge.definition);
  const progress = puzzleProgress(s.challenge.state);
  if (
    !puzzle.valid ||
    !wordTilesPuzzlePacks.rules.validateState(
      s.challenge.definition,
      s.challenge.state
    ).valid ||
    challengeSolved(s) !==
      (progress.score !== null && progress.score >= puzzle.value.target)
  )
    throw new BrokenContract(
      'The challenge verdict disagrees with the score target',
      s.challenge.state
    );
}

export const TABLE_INVARIANTS: readonly SystemInvariant<WordTilesTable>[] = [
  {
    id: 'word-tiles.table-accounts-for-its-tiles',
    contract:
      'A deal accounts for every tile, with matching board, rack and bag counts after each turn.',
    basis: 'product/games/word-tiles/specs/word-tiles-racks.feature',
    evidence: 'the public position, the tiles on the board and the hidden deal',
    domain: 'gameplay',
    scope: 'a Word Tiles table',
    timing: 'step',
    guarantee: 'safety',
    severity: 'high',
    trust: 'proven',
    needs: [],
    check: ({ surface }) => checkTable(surface),
  },
  {
    id: 'word-tiles.one-move-score-reaches-target',
    contract:
      'A one-move challenge is solved exactly when the accepted placement scores at least its target.',
    basis: 'product/games/word-tiles/specs/word-tiles-challenges.feature',
    evidence:
      'the position after the placement, its score and the challenge target',
    domain: 'gameplay',
    scope: 'a one-move challenge',
    timing: 'step',
    guarantee: 'safety',
    severity: 'high',
    trust: 'proven',
    needs: [],
    check: ({ surface }) => checkChallenge(surface),
  },
];
