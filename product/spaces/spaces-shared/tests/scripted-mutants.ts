import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const seats = {
  file: 'product/spaces/spaces-shared/src/space-service-command.ts',
  test: 'tests/space-device-control.test.ts',
};

const held = {
  file: 'product/spaces/spaces-shared/src/games.ts',
  test: 'tests/space-held-by-a-game.test.ts',
};

const mutants: readonly Mutant[] = [
  {
    ...seats,
    id: 'a-known-member-joins-again',
    find: 'events: isKnownSeat(state, command.payload)',
    replace: 'events: isOvertaken(state, command.payload)',
    evidence: /\(fail\) a member who is known with this revision joins once/,
  },
  {
    ...seats,
    id: 'somebody-alone-is-written-down',
    find: 'spaceSeatMemberIds(state).length <= 1',
    replace: 'spaceSeatMemberIds(state).length < 1',
    evidence: /\(fail\) the only member of a space comes and goes without a/,
  },
  {
    ...seats,
    id: 'nobody-is-noticed-leaving',
    find: 'if (present.length === 0 && spaceSeatMemberIds(state).length <= 1)',
    replace: 'if (present.length === 0)',
    evidence: /\(fail\) the only member of a space comes and goes without a/,
  },
  {
    ...held,
    id: 'the-game-under-way-is-refused-like-any-other',
    find: 'game !== null && game === held.game',
    replace: 'game !== null && held.game === undefined',
    evidence: /\(fail\) a space that shows nothing yet takes the game already/,
  },
  {
    ...held,
    id: 'any-game-takes-the-place-of-the-one-under-way',
    find: 'game !== null && game === held.game',
    replace: 'game !== null',
    evidence: /\(fail\) a game under way keeps the space from any other game/,
  },
];

export const campaign = {
  entry: import.meta,
  mutants,
  poolId: 'spaces-shared-ts',
} satisfies ScriptedCampaign;
runMutations(campaign);
