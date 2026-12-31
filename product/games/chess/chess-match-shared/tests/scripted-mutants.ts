import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const test = 'tests/saved-lines.test.ts';
const mutants: readonly Mutant[] = [
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-position.ts',
    id: 'king-capture',
    find: 'board.isAttacked(otherKing, board.turn())',
    replace: 'false',
    evidence: /\(fail\) a malformed setup/,
  },
  {
    test: '../chess-rules-shared/tests/phantom-castling.test.ts',
    file: 'product/games/chess/chess-rules-shared/src/fen.ts',
    id: 'phantom-castle',
    find: 'const consistency = fenConsistencyError(fields);',
    replace: 'const consistency: FenError | null = null;',
    evidence: /\(fail\) castling rights without a rook/,
  },
  {
    test: '../chess-rules-shared/tests/fen.test.ts',
    file: 'product/games/chess/chess-rules-shared/src/fen.ts',
    id: 'ignore-pawn-clock',
    find: 'fields.halfmoveClock !== 0',
    replace: 'false',
    evidence:
      /\(fail\) fenConsistencyError > an en-passant target requires the preceding pawn move/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-position.ts',
    id: 'move-after-fifty',
    find: 'board.isDrawByFiftyMoves() || ',
    replace: '',
    evidence: /\(fail\) a terminal draw/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-position.ts',
    id: 'move-with-insufficient-material',
    find: ' || board.isInsufficientMaterial()',
    replace: '',
    evidence: /\(fail\) a terminal draw/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-rules.ts',
    id: 'draw-before-mate',
    find: '!board || board.isCheckmate()',
    replace: '!board',
    evidence: /\(fail\) checkmate on the hundredth halfmove/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-rules.ts',
    id: 'invert-timeout-material',
    find: "side === 'white' ? 'w' : 'b'",
    replace: "side === 'white' ? 'b' : 'w'",
    evidence: /\(fail\) a timeout before the first move/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-line.ts',
    id: 'replace-setup',
    find: 'if (values.has(key))',
    replace: 'if (false)',
    evidence: /\(fail\) archived setup tags/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-line.ts',
    id: 'accept-fractional-ply',
    find: '!Number.isInteger(ply) || ',
    replace: '',
    evidence: /\(fail\) invalid ply indices/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-line.ts',
    id: 'discard-action-mismatch',
    find: 'moves.some((move, index) => move.action !== actions[index])',
    replace: 'false',
    evidence: /\(fail\) move lists and exported records/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-line.ts',
    id: 'ignore-position-mismatch',
    find: 'verified.board.fen() !== position || board.fen() !== position',
    replace: 'false',
    evidence: /\(fail\) move lists and exported records/,
  },
  {
    test,
    file: 'product/games/chess/chess-match-shared/src/chess-line.ts',
    id: 'rewrite-first-position',
    find: "if (history === '') return initialBoard(position);",
    replace: "if (history === '') return new Chess();",
    evidence: /\(fail\) a timeout before the first move/,
  },
];
export const campaign = {
  poolId: 'chess-rules-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
