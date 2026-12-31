import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const movement =
  'product/games/quoridor/quoridor-shared/src/quoridor-movement.ts';
const walls = 'product/games/quoridor/quoridor-shared/src/quoridor-walls.ts';
const geometry =
  'product/games/quoridor/quoridor-shared/src/quoridor-geometry.ts';
const engine = 'product/games/quoridor/quoridor-shared/src/quoridor.ts';
const rules = 'product/games/quoridor/quoridor-shared/src/quoridor-rules.ts';
const test = 'tests/board-oracle.test.ts';
const jumps = {
  test,
  evidence: /\(fail\) jump landings distinguish a fenced approach/,
};
const paths = {
  test,
  evidence:
    /\(fail\) wall placement and shortest paths match independent forward searches/,
};
const inventory = {
  test,
  evidence: /\(fail\) wall inventories debit only the mover/,
};
const mode = {
  test,
  evidence: /\(fail\) foreign modes cannot advertise any actions/,
};
const replay = {
  test,
  evidence: /\(fail\) every replay prefix preserves the mover/,
};

export const occupied = {
  ...jumps,
  file: movement,
  id: 'land-on-occupied-pawn',
  find: 'if (beyond !== null) return [beyond];',
  replace: 'if (beyond !== null) return [adjacent];',
};
const mutants: readonly Mutant[] = [
  occupied,
  {
    ...jumps,
    file: movement,
    id: 'allow-diagonals-before-jump',
    find: 'if (beyond !== null) return [beyond];',
    replace: '',
  },
  {
    ...jumps,
    file: movement,
    id: 'ignore-occupied-landing',
    find: 'landing !== null && !board.occupied.has(landing)',
    replace: 'landing !== null',
  },
  {
    ...jumps,
    file: movement,
    id: 'jump-through-approach-wall',
    find: 'const adjacent = linkedNeighbor(game, from, dx, dy);',
    replace: 'const adjacent = quoridorNeighbor(from, dx, dy);',
  },
  {
    ...jumps,
    file: movement,
    id: 'jump-through-exit-wall',
    find: 'const landing = linkedNeighbor(board.game, from, dx, dy);',
    replace: 'const landing = quoridorNeighbor(from, dx, dy);',
  },
  {
    ...jumps,
    file: movement,
    id: 'lose-left-diagonal',
    find: 'for (const sign of [-1, 1])',
    replace: 'for (const sign of [1])',
  },
  {
    ...paths,
    file: walls,
    id: 'allow-horizontal-overlap',
    find: 'Math.abs(wall.x - other.x) < 2',
    replace: 'Math.abs(wall.x - other.x) < 1',
  },
  {
    ...paths,
    file: walls,
    id: 'forbid-vertical-endpoints',
    find: 'Math.abs(wall.y - other.y) < 2',
    replace: 'Math.abs(wall.y - other.y) <= 2',
  },
  {
    ...paths,
    file: walls,
    id: 'allow-wall-crossings',
    find: "return wall.x === other.x && wall.y === other.y ? 'crossing' : null;",
    replace: 'return null;',
  },
  {
    ...paths,
    file: walls,
    id: 'ignore-trapped-opponents',
    find: 'Number.isFinite(quoridorDistance(next, player)) ? [] : [player]',
    replace:
      'Number.isFinite(quoridorDistance(next, player)) || player !== game.turn ? [] : [player]',
  },
  {
    ...paths,
    file: walls,
    id: 'ignore-fourth-route',
    find: 'Number.isFinite(quoridorDistance(next, player)) ? [] : [player]',
    replace:
      'Number.isFinite(quoridorDistance(next, player)) || player > 2 ? [] : [player]',
  },
  {
    ...paths,
    file: walls,
    id: 'check-before-placement',
    find: 'Number.isFinite(quoridorDistance(next, player))',
    replace: 'Number.isFinite(quoridorDistance(game, player))',
  },
  {
    ...paths,
    file: geometry,
    id: 'shorten-wall-span',
    find: 'for (const from of [start, start + along])',
    replace: 'for (const from of [start])',
  },
  {
    ...paths,
    file: geometry,
    id: 'allow-reverse-crossings',
    find: '1 << ((direction + 2) % 4)',
    replace: '0',
  },
  {
    ...paths,
    file: geometry,
    id: 'route-to-wrong-hill',
    find: 'hill: [quoridorCenter(size)],',
    replace: 'hill: [quoridorCenter(size) + 1],',
  },
  {
    ...inventory,
    file: engine,
    id: 'keep-spent-wall',
    find: "present(remaining[player], 'remaining[player]') - 1",
    replace: "present(remaining[player], 'remaining[player]')",
  },
  {
    ...inventory,
    file: walls,
    id: 'allow-sixth-hill-wall',
    find: "if (game.remaining[game.turn] === 0) return 'no-walls';",
    replace: '',
  },
  {
    ...inventory,
    file: engine,
    id: 'allow-voluntary-pass',
    find: 'if (!quoridorMustPass(game)) return null;',
    replace: '',
  },
  {
    ...inventory,
    file: engine,
    id: 'allow-out-of-turn-action',
    find: 'if (game.winner !== null || player !== game.turn) return null;',
    replace: 'if (game.winner !== null) return null;',
  },
  {
    ...mode,
    file: rules,
    id: 'advertise-foreign-actions',
    find: 'return game === null ? [] : legalQuoridorActions(game);',
    replace: 'return legalQuoridorActions(decodeQuoridor(position));',
  },
  {
    ...mode,
    file: rules,
    id: 'expose-foreign-history',
    find: 'return game === null ? [] : recordedQuoridorMoves(game);',
    replace: 'return recordedQuoridorMoves(decodeQuoridor(position));',
  },
  {
    ...replay,
    file: engine,
    id: 'replay-future-ply',
    find: 'actions.slice(0, ply)',
    replace: 'actions.slice(0, ply + 1)',
  },
  {
    ...replay,
    file: engine,
    id: 'accept-fractional-ply',
    find: '!Number.isInteger(ply) || ',
    replace: '',
  },
  {
    ...replay,
    file: engine,
    id: 'discard-illegal-replay-step',
    find: "if (next === null) throw new Error('Invalid Quoridor action history');",
    replace: 'if (next === null) continue;',
  },
  {
    ...replay,
    file: rules,
    id: 'credit-next-seat',
    find: 'sideAt(next.winner)',
    replace: 'sideAt(next.turn)',
  },
  {
    ...replay,
    file: rules,
    id: 'rewrite-move-origin',
    find: 'before: encodeQuoridor(previous)',
    replace: 'before: encodeQuoridor(next)',
  },
  {
    test,
    evidence: /\(fail\) independent complete hill match/,
    file: geometry,
    id: 'miss-hill-victory',
    find: 'hill: [quoridorCenter(size)],',
    replace: 'hill: [quoridorCenter(size) - 1],',
  },
  {
    test,
    evidence: /\(fail\) independent complete classic match/,
    file: geometry,
    id: 'miss-north-victory',
    find: '(size - 1) * size + column',
    replace: '(size - 2) * size + column',
  },
];
export const campaign = {
  poolId: 'quoridor-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
