import { anyOf, anyPick } from '@libs/game-scenarios-harness-ts/draws';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type SystemTarget,
  systemTarget,
} from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Gen } from '@pkgs/harness-root-shared-ts/gen';
import type { Rng } from '@pkgs/harness-root-shared-ts/rng';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { atTheSameTime, matchActions } from './actions';
import type { Choice, Opening } from './choices';
import { CHOICES, farPositions, USUAL_OPENING, WINNING_LINES } from './choices';
import { acceptsStep, FAULT_ACTIONS, MATCH_FAULTS } from './faults';
import { matchInvariants } from './invariants';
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
  const actions = matchActions(choices);
  return systemTarget<MatchWorld>({
    id: gathering.id,
    title: gathering.title,
    domain: 'multiplayer',
    sources: [
      'libs/game-matchmaking-shared-ts',
      'libs/game-matchmaking-search-shared-ts',
      'libs/game-session-server-ts',
      'libs/game-session-shared-ts',
      'libs/notifications-server-ts',
      'pkgs/matchmaking-sql-shared-ts',
      'pkgs/outbox-shared-ts',
      'pkgs/room-root-server-ts',
      'pkgs/sync-engine-server-ts',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Production commands, permissions, receipts, outbox, consumers and match rooms run on an in-memory database and in-memory rooms. Devices and their connections are simulated from what the client does; screens, push messages and the control of one space by several devices are not.',
    system: defineSystem<MatchWorld, MatchArgs>({
      name: gathering.id.replace('/', '.'),
      args: { choices: [usual.id], opening: USUAL_OPENING, begins: 'paired' },
      sample: () => anyMatch(choices),
      runtimes: [MATCH_RUNTIME],
      create: (session, args) => openMatchWorld(session, args, parts),
      actions: [...actions, ...FAULT_ACTIONS],
    }),
    overlapping: atTheSameTime(actions),
    faults: MATCH_FAULTS,
    invariants: matchInvariants(choices),
    accepts: acceptsStep,
    observe: observeMatches,
    settle: recover,
    elapse: { minMs: 1, maxMs: 8_000 },
    maxSteps: 24,
  });
}

export const MATCH_GATHERINGS = { pairs: PAIRS, groups: GROUPS } as const;

export const MATCHES = {
  pairs: matchTarget(PAIRS),
  groups: matchTarget(GROUPS),
};
export const MATCH_TARGETS: readonly ScenarioTarget[] = Object.values(MATCHES);
