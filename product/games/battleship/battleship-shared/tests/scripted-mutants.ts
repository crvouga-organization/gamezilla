import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const rules =
  'product/games/battleship/battleship-shared/src/battleship-rules.ts';
const fleet =
  'product/games/battleship/battleship-shared/src/battleship-fleet.ts';
const rounds =
  'product/games/battleship/battleship-shared/src/battleship-rounds.ts';
const position =
  'product/games/battleship/battleship-shared/src/battleship-position.ts';
const helpers =
  'product/games/battleship/battleship-shared/src/position-helpers.ts';
const test = 'tests/private-combat.test.ts';
const privacy = {
  test,
  evidence: /\(fail\) distinct hidden fleets give identical public transcripts/,
};
const reveal = { test, evidence: /\(fail\) a ship reveals only its own cells/ };
const opening = {
  test,
  evidence: /\(fail\) opening move validation refuses fabricated outcomes/,
};
const power = {
  test,
  evidence: /\(fail\) each side spends its own power once/,
};
const hull = {
  test,
  evidence: /\(fail\) full replay and live play reject reused or invented hits/,
};
const volley = {
  test,
  evidence: /\(fail\) both application and replay reject truncated/,
};
const ending = {
  test,
  evidence: /\(fail\) the seventeenth hit ends the volley immediately/,
};
export const leak = {
  ...privacy,
  file: rules,
  id: 'expose-unsunk-ship',
  find: 'results.push(shotAction(shot));',
  replace:
    "results.push(shotAction(shot) + (shot.outcome === 'hit' ? ':' + ship?.ship : ''));",
};
const mutants: readonly Mutant[] = [
  leak,
  {
    ...privacy,
    file: rules,
    id: 'expose-fleet-on-single-miss',
    find: "return shotAction({ cell: first, outcome: 'miss' });",
    replace:
      "return shotAction({ cell: first, outcome: 'miss' }) + ':' + fleet[0].bow + fleet[0].orientation;",
  },
  {
    ...power,
    file: rules,
    id: 'expose-fleet-on-miss',
    find: 'results.push(shotAction(shot));',
    replace:
      "results.push(shotAction(shot) + (shot.outcome === 'miss' ? ':' + fleet[0].bow + fleet[0].orientation : ''));",
  },
  {
    ...privacy,
    file: rules,
    id: 'target-own-fleet',
    find: 'parseFleet(setups[otherSide(battle.turn)], boardFor(mode))',
    replace: 'parseFleet(setups[battle.turn], boardFor(mode))',
  },
  {
    ...reveal,
    file: rules,
    id: 'share-opponent-shot-history',
    find: 'planned.cells,\n    battle.shots[battle.turn],',
    replace: 'planned.cells,\n    battle.shots[otherSide(battle.turn)],',
  },
  {
    ...privacy,
    file: rules,
    id: 'sink-on-first-hit',
    find: 'ship.cells.every((c) => hits.has(c))',
    replace: 'ship.cells.some((c) => hits.has(c))',
  },
  {
    ...reveal,
    file: rules,
    id: 'expose-powered-hull',
    find: 'revealSunkCells ? { cells: ship.cells } : {}',
    replace: '{ cells: ship.cells }',
  },
  {
    ...reveal,
    file: rules,
    id: 'hide-classic-sunk-hull',
    find: 'revealSunkCells ? { cells: ship.cells } : {}',
    replace: '{}',
  },
  {
    ...reveal,
    file: rules,
    id: 'forget-previous-hits',
    find: "prior.filter((s) => s.outcome !== 'miss').map((s) => s.cell)",
    replace: '[]',
  },
  {
    ...opening,
    file: fleet,
    id: 'accept-overlapping-fleet',
    find: 'return new Set(cells).size === cells.length;',
    replace: 'return true;',
  },
  {
    ...opening,
    file: rounds,
    id: 'permit-repeated-target',
    find: 'if (!boardFor(mode).contains(cell) || targeted.has(cell)) return [];',
    replace: 'if (!boardFor(mode).contains(cell)) return [];',
  },
  {
    ...opening,
    file: rounds,
    id: 'ignore-proposal-suffix',
    find: 'if (!round || !body || extra.length) return null;',
    replace: 'if (!round || !body) return null;',
  },
  {
    ...power,
    file: rules,
    id: 'recharge-spent-power',
    find: 'if (!availableRound(battle, request.round)) return null;',
    replace: '',
  },
  {
    ...power,
    file: rounds,
    id: 'retarget-spent-neighbour',
    find: 'at !== null && boardFor(mode).contains(at) && !targeted.has(at)',
    replace: 'at !== null && boardFor(mode).contains(at)',
  },
  {
    ...hull,
    file: helpers,
    id: 'reuse-sunken-hull-hit',
    find: 'for (const cell of shot.cells ?? []) unclaimed.delete(cell);',
    replace: '',
  },
  {
    ...hull,
    file: position,
    id: 'skip-live-hull-validation',
    find: 'if (!sunkCellsConsistent(shots, shot)) return { ok: false, won: false };',
    replace: '',
  },
  {
    ...hull,
    file: position,
    id: 'skip-replay-hull-validation',
    find: 'if (!sunkCellsConsistentFromHits(state.unclaimedHits, shot)) return null;',
    replace: '',
  },
  {
    ...hull,
    file: position,
    id: 'permit-repeat-sink',
    find: 'if (prior.ship === shot.ship) return { ok: false, won: false };',
    replace: '',
  },
  {
    ...volley,
    file: position,
    id: 'accept-incomplete-volley',
    find: 'if (!won && shots.length !== expected.length) return null;\n  return { volley, hit, won, round };',
    replace: 'return { volley, hit, won, round };',
  },
  {
    ...volley,
    file: position,
    id: 'reorder-volley',
    find: 'if (won || shot.cell !== expected[index]) return null;',
    replace: 'if (won) return null;',
  },
  {
    ...volley,
    file: position,
    id: 'replay-spent-power',
    find: 'return args.powers && !args.spent.has(args.round);',
    replace: 'return args.powers;',
  },
  {
    ...ending,
    file: rules,
    id: 'continue-winning-volley',
    find: 'if (hits.size === fleet.reduce((n, ship) => n + ship.length, 0)) break;',
    replace: '',
  },
  {
    ...ending,
    file: rules,
    id: 'resolve-after-victory',
    find: 'if (!request || battle.winner !== null) return null;',
    replace: 'if (!request) return null;',
  },
  {
    ...ending,
    file: position,
    id: 'retain-turn-after-miss',
    find: 'keepsTurn(mode) && outcome.hit && !outcome.won',
    replace: 'keepsTurn(mode) && !outcome.won',
  },
  {
    ...ending,
    file: position,
    id: 'award-opponent-victory',
    find: 'winner: won ? mover : null,',
    replace: 'winner: won ? otherSide(mover) : null,',
  },
  {
    ...ending,
    file: position,
    id: 'replay-after-victory',
    find: 'if (winner !== null) return null;',
    replace: '',
  },
];
export const campaign = {
  poolId: 'battleship-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
