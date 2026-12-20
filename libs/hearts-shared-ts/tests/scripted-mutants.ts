import {
  type Mutant,
  runMutations,
} from '@pkgs/property-shared-ts/mutation-runner';

const cards = 'libs/hearts-shared-ts/src/hearts-cards.ts';
const actions = 'libs/hearts-shared-ts/src/hearts-actions.ts';
const tricks = 'libs/hearts-shared-ts/src/hearts-tricks.ts';
const test = 'tests/scoring-oracle.test.ts';
const split = {
  test,
  file: tricks,
  evidence: /\(fail\) a split Hearts deal awards only completed tricks/,
};
const moon = {
  test,
  file: tricks,
  evidence: /\(fail\) shooting the moon charges every opponent/,
};
const ending = {
  test,
  file: actions,
  evidence: /\(fail\) the last heart ends a match exactly at the target/,
};
const opening = {
  test,
  file: tricks,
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
    find: 'if (trick.cards.length === 4) {',
    replace: 'if (trick.cards.length >= 3) {',
  },
  {
    ...split,
    id: 'charge-leader-instead-of-winner',
    find: 'const winner = trickWinner(trick);',
    replace: 'const winner = trick.leader;',
  },
  {
    ...split,
    id: 'overwrite-previous-tricks',
    find: "present(taken[winner], 'taken[winner]') + points",
    replace: 'points',
  },
  {
    ...moon,
    id: 'charge-shooter',
    find: 'seat === shooter ? 0 : total',
    replace: 'seat === shooter ? total : 0',
  },
  {
    ...moon,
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
    find: "format === 'single' || scores.some",
    replace: 'scores.some',
  },
  {
    ...ending,
    file: tricks,
    id: 'miss-exact-target',
    find: 'score >= targetScore(format)',
    replace: 'score > targetScore(format)',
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
    find: 'lowestSeats(ended.scores)',
    replace: 'lowestSeats(ended.scores).slice(0, 1)',
  },
  {
    ...opening,
    id: 'permit-any-opening-lead',
    find: "if (firstTrick) return hand.filter((card) => card === '2C');",
    replace: 'if (firstTrick) return [...hand];',
  },
  {
    ...opening,
    id: 'allow-reneging',
    find: 'if (following.length > 0) return following;',
    replace: 'if (following.length > 0) return [...hand];',
  },
  {
    ...opening,
    id: 'allow-opening-queen-discard',
    find: ' && card !== QUEEN_OF_SPADES',
    replace: '',
  },
  {
    ...opening,
    id: 'block-forced-penalty-discard',
    find: 'return safe.length > 0 ? safe : [...hand];',
    replace: 'return safe;',
  },
  {
    ...opening,
    id: 'lead-unbroken-hearts',
    find: 'const leads = heartsBroken(position)',
    replace: 'const leads = true',
  },
];
export const campaign = { entry: import.meta, mutants };
runMutations(campaign);
