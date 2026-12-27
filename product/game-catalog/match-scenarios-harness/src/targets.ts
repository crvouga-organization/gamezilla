import { assert } from '@platform/assert-shared/singleton';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Gen } from '@platform/test-runtime-shared/gen';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { anyOf, anyPick } from '@product/game-scenarios-harness/draws';
import { atTheSameTime, matchActions, SEARCH_ACTIONS } from './actions';
import type { Choice, Opening } from './choices';
import { CHOICES, farPositions, USUAL_OPENING, WINNING_LINES } from './choices';
import {
  acceptsStep,
  eligibleFault,
  FAULT_ACTIONS,
  MATCH_FAULTS,
  watchMatchFaults,
} from './faults';
import { matchInvariants, SEARCH_INVARIANTS } from './invariants';
import type { MatchParts } from './parts';
import { PRODUCTION_PARTS } from './parts';
import { observeMatches, recover } from './recovery';
import type { Beginning, MatchArgs, MatchWorld } from './world';
import { openMatchWorld } from './world';

const MATCH_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: 1_700_000_000_000 }),
});

type Gathering = {
  readonly id: string;
  readonly title: string;
  readonly takesPart: (choice: Choice) => boolean;
};

const PAIRS: Gathering = {
  id: 'matches/pairs',
  title: 'Matched games of two people, from the search to the rematch',
  takesPart: ({ seats }) => seats === 2,
};

const GROUPS: Gathering = {
  id: 'matches/groups',
  title: 'Matched games of three and four people',
  takesPart: ({ seats }) => seats > 2,
};

const SEARCH: Gathering = {
  id: 'matches/search',
  title: 'Opponent searches, cancellations and retries with one seat left',
  takesPart: () => true,
};

function anySearch(choices: readonly Choice[]): Gen<MatchArgs> {
  const games = [...new Set(choices.map(({ game }) => game))];
  return (rng) => {
    const game = anyOf(games, rng);
    const offered = choices.filter((choice) => choice.game === game);
    const first = anyOf(offered, rng);
    const others = offered.filter(({ id }) => id !== first.id);
    const mix = others.length > 0 && anyPick(rng) % 3 === 0;
    return {
      choices: mix ? [first.id, anyOf(others, rng).id] : [first.id],
      opening: USUAL_OPENING,
      begins: 'waiting',
    };
  };
}

const SOON_OVER = 2;
const BEGINNINGS: readonly Beginning[] = [
  'apart',
  'paired',
  'paired',
  'under way',
  'under way',
  'under way',
  'played',
  'played',
];

function laterOpenings({ game, seats }: Choice): readonly Opening[] {
  assert.ok(seats > 0, 'a matched game has seats');
  return (WINNING_LINES[game] ?? []).flatMap((moves, line) =>
    moves
      .map((_, played) => ({ line, played, from: null }))
      .filter(
        ({ played }) =>
          played > 0 && played % seats === 0 && played + seats < moves.length
      )
  );
}

function openingsOf(choice: Choice): readonly (readonly Opening[])[] {
  const lines = WINNING_LINES[choice.game] ?? [];
  const later = laterOpenings(choice);
  const isLate = ({ line, played }: Opening): boolean =>
    (lines[line]?.length ?? 0) - played - choice.seats <= SOON_OVER;
  return [
    lines.map((_, line) => ({ ...USUAL_OPENING, line })),
    later.filter((opening) => !isLate(opening)),
    later.filter(isLate),
    farPositions(choice.game).map((from) => ({ ...USUAL_OPENING, from })),
  ].filter((openings) => openings.length > 0);
}

const KINDS_OF_PLAY: readonly Choice['play'][] = [
  'open',
  'open',
  'open',
  'setup',
  'hands',
  'live',
];

function anyMatch(choices: readonly Choice[]): Gen<MatchArgs> {
  const kinds = KINDS_OF_PLAY.filter((play) =>
    choices.some((choice) => choice.play === play)
  );
  const anyGame = (rng: Rng): string => {
    const play = anyOf(kinds, rng);
    const suited = choices.filter((choice) => choice.play === play);
    return anyOf([...new Set(suited.map(({ game }) => game))], rng);
  };
  const clocks = (game: string, rng: Rng): Choice => {
    const own = choices.filter((choice) => choice.game === game);
    const kinds = [...new Set(own.map(({ clock }) => clock.kind))];
    const kind = anyOf(kinds, rng);
    return anyOf(
      own.filter(({ clock }) => clock.kind === kind),
      rng
    );
  };
  return (rng) => {
    const game = anyGame(rng);
    const first = clocks(game, rng);
    const second = clocks(game, rng);
    const isSingle = anyPick(rng) % 3 > 0 || second.id === first.id;
    const openings = openingsOf(first);
    return {
      choices: isSingle ? [first.id] : [first.id, second.id],
      opening:
        openings.length === 0
          ? USUAL_OPENING
          : anyOf(anyOf(openings, rng), rng),
      begins: anyOf(BEGINNINGS, rng),
    };
  };
}

export function matchTarget(
  gathering: Gathering,
  parts: MatchParts = PRODUCTION_PARTS
): SystemTarget<MatchWorld> {
  const choices = CHOICES.filter(gathering.takesPart);
  const [usual] = choices;
  if (usual === undefined)
    throw new Error(`${gathering.id}: no offered choice takes part`);
  const searching = gathering.id === SEARCH.id;
  const actions = searching ? SEARCH_ACTIONS : matchActions(choices);
  return systemTarget<MatchWorld>({
    id: gathering.id,
    title: gathering.title,
    domain: 'multiplayer',
    sources: [
      'product/play/game-matchmaking-shared',
      'product/play/game-matchmaking-search-shared',
      'product/play/game-session-server',
      'product/play/game-session-shared',
      'product/notifications/notifications-server',
      'platform/matchmaking/matchmaking-sql-shared',
      'platform/outbox/outbox-shared',
      'platform/room/room-server',
      'platform/sync-engine/sync-engine-server',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Production commands, permissions, receipts, outbox, consumers and match rooms run on an in-memory database and in-memory rooms. Devices and their connections are simulated from what the client does; screens, push messages and the control of one space by several devices are not.',
    system: defineSystem<MatchWorld, MatchArgs>({
      name: gathering.id.replace('/', '.'),
      args: {
        choices: [usual.id],
        opening: USUAL_OPENING,
        begins: searching ? 'waiting' : 'paired',
      },
      sample: () => (searching ? anySearch(choices) : anyMatch(choices)),
      runtimes: [MATCH_RUNTIME],
      create: (session, args) => openMatchWorld(session, args, parts),
      actions: [...actions, ...FAULT_ACTIONS],
    }),
    overlapping: atTheSameTime(actions),
    faults: MATCH_FAULTS,
    watchFaults: (world, _step, initial) =>
      watchMatchFaults(world, initial ? 'initial' : undefined),
    invariants: searching ? SEARCH_INVARIANTS : matchInvariants(choices),
    accepts: acceptsStep,
    enabled: eligibleFault,
    observe: observeMatches,
    settle: recover,
    elapse: { minMs: 1, maxMs: 8_000 },
    maxSteps: 24,
  });
}

export const MATCH_GATHERINGS = {
  pairs: PAIRS,
  groups: GROUPS,
  search: SEARCH,
} as const;

export const MATCHES = {
  pairs: matchTarget(PAIRS),
  groups: matchTarget(GROUPS),
  search: matchTarget(SEARCH),
};
export const MATCH_TARGETS: readonly ScenarioTarget[] = Object.values(MATCHES);
