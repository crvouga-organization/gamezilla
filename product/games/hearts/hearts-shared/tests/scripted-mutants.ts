import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const cards = 'product/games/hearts/hearts-shared/src/card-values.ts';
const actions = 'product/games/hearts/hearts-shared/src/hearts-actions.ts';
const scoring = 'product/games/hearts/hearts-shared/src/scoring.ts';
const tricks = 'product/games/hearts/hearts-shared/src/hearts-tricks.ts';
const limits = 'product/games/hearts/hearts-shared/src/hearts-limits.ts';
const test = 'tests/scoring-oracle.test.ts';
const split = {
  test,
  file: tricks,
  evidence: /\(fail\) a split Hearts deal awards only completed tricks/,
};
const moon = {
  test,
  file: scoring,
  evidence: /\(fail\) shooting the moon charges every opponent/,
};
const ending = {
  test,
  file: actions,
  evidence: /\(fail\) the last heart ends a match exactly at the target/,
};
const opening = {
  test,
  file: 'product/games/hearts/hearts-shared/src/legal-play.ts',
  evidence: /\(fail\) opening proposals respect suit/,
};

export const queen = {
  ...split,
  file: cards,
  id: 'undercharge-classic-queen',
  find: 'if (card === QUEEN_OF_SPADES) return 13;',
  replace: 'if (card === QUEEN_OF_SPADES) return 12;',
};
const mutants: readonly Mutant[] = [
  queen,
  {
    ...split,
    file: cards,
    id: 'use-classic-spot-queen',
    find: '? 25',
    replace: '? 13',
  },
  {
    ...split,
    file: cards,
    id: 'undercharge-spot-hearts',
    find: 'rankOf(card) + 2',
    replace: 'rankOf(card) + 1',
  },
  {
    ...split,
    id: 'off-suit-can-win',
    find: 'suitOf(card) === led && rankOf(card) > bestRank',
    replace: 'rankOf(card) > bestRank',
  },
  {
    ...split,
    id: 'charge-incomplete-trick',
    find: 'if (trick.cards.length === 4) {\n      const winner = trickWinner(trick);\n      const points = trick.cards.reduce(',
    replace:
      'if (trick.cards.length >= 3) {\n      const winner = trickWinner(trick);\n      const points = trick.cards.reduce(',
  },
  {
    ...split,
    file: scoring,
    id: 'charge-incomplete-trick-in-taken-points',
    find: 'if (trick.cards.length === 4) {\n      const winner = trickWinner(trick);\n      const points = trickPoints(',
    replace:
      'if (trick.cards.length >= 3) {\n      const winner = trickWinner(trick);\n      const points = trickPoints(',
  },
  {
    ...split,
    id: 'charge-leader-instead-of-winner',
    find: 'const winner = trickWinner(trick);\n      const points = trick.cards.reduce(',
    replace:
      'const winner = trick.leader;\n      const points = trick.cards.reduce(',
  },
  {
    ...split,
    file: scoring,
    id: 'charge-leader-instead-of-winner-in-taken-points',
    find: 'const winner = trickWinner(trick);\n      const points = trickPoints(',
    replace: 'const winner = trick.leader;\n      const points = trickPoints(',
  },
  {
    ...split,
    id: 'overwrite-previous-tricks',
    find: "        0\n      );\n      taken[winner] = present(taken[winner], 'taken[winner]') + points",
    replace: '        0\n      );\n      taken[winner] = points',
  },
  {
    ...split,
    file: scoring,
    id: 'overwrite-previous-tricks-in-taken-points',
    find: "trickPoints(trick.cards, rules);\n      taken[winner] = present(taken[winner], 'taken[winner]') + points",
    replace: 'trickPoints(trick.cards, rules);\n      taken[winner] = points',
  },
  {
    ...moon,
    id: 'charge-shooter-after-add',
    find: 'return seat === shot.shooter ? 0 : swing;',
    replace: 'return seat === shot.shooter ? swing : 0;',
  },
  {
    ...moon,
    test: 'tests/table-rules.test.ts',
    evidence: /\(fail\) Spot Hearts prices every pip and awards the whole pot/,
    id: 'charge-shooter',
    find: 'seat === shooter ? 0 : total',
    replace: 'seat === shooter ? total : 0',
  },
  {
    ...moon,
    test: 'tests/table-rules.test.ts',
    evidence: /\(fail\) Spot Hearts prices every pip and awards the whole pot/,
    id: 'ignore-first-seat-moon',
    find: 'return shooter < 0',
    replace: 'return shooter <= 0',
  },
  {
    ...moon,
    file: cards,
    id: 'use-classic-spot-moon',
    find: "format === 'spot' ? 129 : DEAL_POINTS",
    replace: 'DEAL_POINTS',
  },
  {
    ...moon,
    id: 'continue-single-deal',
    find: "if (rules.format === 'single') return true;",
    replace: '',
  },
  {
    ...ending,
    file: limits,
    id: 'miss-exact-target',
    find: 'score >= scoreLimit(rules)',
    replace: 'score > scoreLimit(rules)',
  },
  {
    ...ending,
    id: 'discard-cumulative-scores',
    find: "score + present(added[seat], 'added[seat]')",
    replace: "present(added[seat], 'added[seat]')",
  },
  {
    ...ending,
    id: 'lose-tied-winners',
    find: "    label,\n    winners: ended.phase === 'done' ? lowestSeats(ended.scores) : null,",
    replace:
      "    label,\n    winners: ended.phase === 'done' ? lowestSeats(ended.scores).slice(0, 1) : null,",
  },
  {
    ...ending,
    test: 'tests/variants.test.ts',
    evidence:
      /\(fail\) a Player Choice moon that leaves lowest scores level names every tied seat/,
    id: 'lose-tied-winners-after-moon-choice',
    find: "(${effect})`,\n    winners: ended.phase === 'done' ? lowestSeats(ended.scores) : null,",
    replace:
      "(${effect})`,\n    winners: ended.phase === 'done' ? lowestSeats(ended.scores).slice(0, 1) : null,",
  },
  {
    ...opening,
    id: 'permit-any-opening-lead',
    find: "if (!rules.rotateLead) return hand.filter((card) => card === '2C');",
    replace: 'if (!rules.rotateLead) return [...hand];',
  },
  {
    ...opening,
    id: 'allow-reneging',
    find: 'if (following.length > 0) return following;',
    replace: 'if (following.length > 0) return [...hand];',
  },
  {
    ...opening,
    evidence: /\(fail\) a rotating opening lead avoids hearts/,
    id: 'allow-opening-queen-discard',
    find: 'if (safe) return safe;',
    replace: "if (safe) return hand.filter((card) => suitOf(card) !== 'H');",
  },
  {
    ...opening,
    id: 'allow-first-trick-queen-discard',
    find: ' && card !== QUEEN_OF_SPADES',
    replace: '',
  },
  {
    ...opening,
    id: 'block-forced-penalty-discard',
    find: 'return safe.length > 0 ? safe : null;',
    replace: 'return safe;',
  },
  {
    ...opening,
    id: 'misreport-open-lead-restriction',
    test: 'tests/variants.test.ts',
    evidence: /\(fail\) whoever leads a rotating first trick/,
    find: 'if (firstTrickRestriction(rules, hand))',
    replace: "if (rules.breaking !== 't1points')",
  },
  {
    ...opening,
    id: 'lead-unbroken-hearts',
    find: 'const leads = heartsBroken(position)',
    replace: 'const leads = true',
  },
];
export const campaign = {
  poolId: 'hearts-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
