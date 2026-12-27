import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { anyPick, nextPick } from '@product/game-scenarios-harness/draws';
import { afterGameFault } from '@product/game-scenarios-harness/recovery';
import { rulesPackages } from '@product/game-scenarios-harness/rules-packages';
import fc from 'fast-check';
import { prepare, recoverRecord, replayTruncated, reread } from './records';
import type { Doubt, Playout, PlayoutInput, Referee } from './referee';
import {
  advance,
  attempt,
  compareOffers,
  legalAction,
  openPlayout,
} from './referee';

export type RefereedGame<M> = {
  readonly id: string;
  readonly subject: string;
  readonly name: string;
  readonly specs: string;
  readonly rules: GameRules;
  readonly referee: Referee<M>;
};

const AFTER_THE_END = 3;
const DEALS = 1_000;

function going<M>({ over, doubts }: Playout<M>): boolean {
  return !over && doubts.length === 0;
}

function judging<M>({ over, doubts, tried }: Playout<M>): boolean {
  return doubts.length === 0 && (!over || tried < AFTER_THE_END);
}

function playSome<M>(
  playout: Playout<M>,
  count: number,
  choose: (pick: number) => string | null,
  pick: number
): void {
  let next = pick;
  for (let ply = 0; ply < count && going(playout); ply += 1) {
    const action = choose(next);
    if (action === null) return;
    advance(playout, action);
    next = nextPick(next);
  }
}

function sittingOut<M>({ idle }: Referee<M>) {
  if (idle === undefined) return [];
  return [
    defineAction<Playout<M>, [number]>({
      name: 'sitOut',
      enabled: going,
      weight: 2,
      sample: () => (rng) => [2 + (anyPick(rng) % 8)],
      act: (playout, count) => {
        playSome(playout, count, () => idle(playout.model), 0);
        compareOffers(playout);
        playout.note = 'sat out';
      },
    }),
  ];
}

function attempting<M>() {
  return defineAction<Playout<M>, [number, number]>({
    name: 'attempt',
    enabled: judging,
    weight: 2,
    sample: () => (rng) => [1 + (anyPick(rng) % 8), anyPick(rng)],
    act: (playout, count, pick) => {
      let next = pick;
      if (playout.over) playout.tried += 1;
      for (let turn = 0; turn < count; turn += 1) {
        attempt(playout, next);
        next = nextPick(next);
      }
    },
  });
}

function preparing<M>({ prepared }: Referee<M>) {
  if (prepared === undefined) return [];
  return [
    defineAction<Playout<M>, [number]>({
      name: 'prepare',
      enabled: ({ doubts, actions }) =>
        doubts.length === 0 && actions.length === 0,
      weight: 2,
      sample: () => (rng) => [anyPick(rng)],
      act: prepare,
    }),
  ];
}

function rereading<M>() {
  return defineAction<Playout<M>, [number]>({
    name: 'readAgain',
    enabled: judging,
    weight: 1.5,
    sample: () => (rng) => [anyPick(rng)],
    act: (playout, pick) => {
      if (playout.over) playout.tried += 1;
      reread(playout, pick);
    },
  });
}

function truncatedRecord<M>() {
  return defineAction<Playout<M>, [number]>({
    name: 'replayTruncated',
    enabled: (playout) =>
      judging(playout) && playout.remembers && playout.actions.length > 0,
    sample: () => (rng) => [anyPick(rng)],
    act: (playout, pick) => {
      if (playout.over) playout.tried += 1;
      replayTruncated(playout, pick);
    },
  });
}

function actionsOf<M>(referee: Referee<M>) {
  return [
    ...sittingOut(referee),
    ...preparing(referee),
    attempting<M>(),
    rereading<M>(),
    truncatedRecord<M>(),
    defineAction<Playout<M>, [number]>({
      name: 'move',
      enabled: going,
      weight: 3,
      sample: () => (rng) => [anyPick(rng)],
      act: (playout, pick) => {
        playSome(playout, 1, (next) => legalAction(playout, next), pick);
        compareOffers(playout);
        playout.note = 'moved';
      },
    }),
    defineAction<Playout<M>, [number, number]>({
      name: 'playOn',
      enabled: going,
      weight: 3,
      sample: () => (rng) => [2 + (anyPick(rng) % 10), anyPick(rng)],
      act: (playout, count, pick) => {
        playSome(playout, count, (next) => legalAction(playout, next), pick);
        compareOffers(playout);
        playout.note = 'played on';
      },
    }),
    defineAction<Playout<M>, [number, number]>({
      name: 'race',
      enabled: going,
      weight: 1.5,
      sample: () => (rng) => [2 + (anyPick(rng) % 12), anyPick(rng)],
      act: (playout, count, pick) => {
        playSome(
          playout,
          count,
          (next) =>
            referee.nearer(playout.model, next) ?? legalAction(playout, next),
          pick
        );
        compareOffers(playout);
        playout.note = 'raced';
      },
    }),
  ];
}

const RULES_LAWS = 'product/play/game-session-harness/src/game-rules-laws.ts';

const ASPECTS: Readonly<
  Record<
    Doubt['about'],
    Pick<SystemInvariant<unknown>, 'contract' | 'evidence' | 'trust'> & {
      readonly claim: string;
      readonly laws?: string;
    }
  >
> = {
  offers: {
    claim: 'offers-exactly-the-legal-moves',
    contract:
      'The moves offered in a position are exactly the ones the rules allow, each once.',
    evidence: 'the missing and the extra moves',
    trust: 'proven',
  },
  refusals: {
    claim: 'refuses-moves-the-rules-forbid',
    contract: 'A move the rules forbid is refused.',
    evidence: 'the accepted move and the position',
    trust: 'proven',
  },
  board: {
    claim: 'moves-change-the-board-as-the-rules-say',
    contract: 'After every move the board is the one the rules give.',
    evidence: 'the moves and both boards',
    trust: 'proven',
  },
  ending: {
    claim: 'ends-as-the-rules-say',
    contract:
      'After every move the winner, the reason and the next turn are the ones the rules give.',
    evidence: 'the moves and both answers',
    trust: 'proven',
  },
  mirror: {
    claim: 'mirrored-moves-mirror-the-result',
    contract:
      'Playing the mirrored move in the mirrored position gives the mirrored position and result.',
    evidence: 'the move, the position and both results',
    trust: 'proven',
    laws: 'product/game-catalog/turn-game-scenarios-harness/tests/mirrored-moves.test.ts',
  },
  records: {
    claim: 'refuses-records-that-break-the-rules',
    contract:
      'A record gives back every position it went through and no other, and one with a step the rules cannot give is refused.',
    evidence: 'the record, the wrong step and who accepted it',
    trust: 'proven',
    laws: `${RULES_LAWS}, "replaying the accepted actions reproduces every position" and "only a legal action is accepted, and a finished game accepts none"; product/play/game-session-shared/src/game-session-position.ts, "The retained game position does not match its action history"`,
  },
  positions: {
    claim: 'refuses-positions-the-game-cannot-have',
    contract:
      'A position the game cannot have is not recognized, and nothing can be played from it.',
    evidence: 'the position and what the game does with it',
    trust: 'proven',
    laws: `${RULES_LAWS}, "every position a game reaches is recognized as this game alone"`,
  },
  preparation: {
    claim: 'accepts-exactly-the-preparations-the-rules-allow',
    contract:
      'A secret preparation is accepted exactly when it is complete and keeps the placing rules, and it stays as it was placed.',
    evidence: 'the preparation and both answers',
    trust: 'proven',
  },
};

function invariantFor<M>(
  { subject, specs }: RefereedGame<M>,
  about: Doubt['about']
): SystemInvariant<Playout<M>> {
  const { claim, laws, ...aspect } = ASPECTS[about];
  return {
    ...aspect,
    id: `${subject}.${claim}`,
    domain: 'gameplay',
    guarantee: 'safety',
    severity: 'critical',
    scope: 'one game played by its rules alone',
    timing: 'step',
    needs: [],
    basis: laws === undefined ? specs : `${specs}; ${laws}`,
    check: ({ surface }) => {
      const found = surface.doubts.find((item) => item.about === about);
      if (found !== undefined)
        throw new BrokenContract(found.claim, found.evidence);
    },
  };
}

const FIRST: PlayoutInput = { options: [], start: 0 };

const RECORD_FAULTS = {
  replayTruncated: {
    fault: 'partial-completion',
    level: 'harsh',
    boundary: 'recorded moves to game replay',
    contract:
      'A read can return only a prefix of the moves needed for the requested position.',
  },
} as const;

function isPlayoutInput(value: unknown): value is PlayoutInput {
  return typeof value === 'object' && value !== null && 'start' in value;
}

const recordFaults = <M>(playout: Playout<M>) => ({
  replayTruncated: {
    phase: 'recovery' as const,
    choices: judging(playout) && playout.remembers ? playout.actions.length : 0,
    evidence: playout.truncatedReads,
  },
});

function rulesInvariants<M>(
  game: RefereedGame<M>
): readonly SystemInvariant<Playout<M>>[] {
  const { referee } = game;
  const aspects: readonly Doubt['about'][] = [
    'offers',
    'refusals',
    'board',
    'ending',
    'records',
    ...(referee.mirror === undefined ? [] : (['mirror'] as const)),
    ...(referee.strange === undefined ? [] : (['positions'] as const)),
    ...(referee.prepared === undefined ? [] : (['preparation'] as const)),
  ];
  return [
    ...aspects.map((about) => invariantFor(game, about)),
    afterGameFault<Playout<M>>({
      id: 'game-record.recovers-after-a-short-read',
      scope: 'a complete game record after a truncated read and any later play',
      contract:
        'The recovered record shows every accepted move in order and can be extended by the next legal turn while play is open.',
      basis:
        'product/play/specs/game-history.feature and product/play/game-session-harness/src/game-rules-laws.ts',
      evidence:
        'the missing or changed move, or the disagreement with the independent referee on the next turn',
      check: recoverRecord,
    }),
  ];
}

export function refereeTarget<M>(
  game: RefereedGame<M>,
  suffix = ''
): SystemTarget<Playout<M>> {
  const { rules, referee } = game;
  const isAlwaysAlike =
    referee.starts === undefined &&
    rules.hands === undefined &&
    rules.setup === undefined;
  return systemTarget<Playout<M>>({
    id: `games/${game.id}/rules${suffix}`,
    title: `${game.name}: the rules of play against an independent referee`,
    domain: 'gameplay',
    sources: rulesPackages(rules),
    mechanisms: ['model-based', 'invariant', 'metamorphic', 'fault-injection'],
    faults: RECORD_FAULTS,
    watchFaults: directFaults(recordFaults<M>),
    simulation:
      'Only the rules of the game run. Rooms, devices and storage are left out.',
    system: defineSystem<Playout<M>, unknown>({
      name: `rules-${game.id}`,
      create: (_session, args) =>
        openPlayout(rules, referee, isPlayoutInput(args) ? args : FIRST),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: actionsOf(referee),
    }),
    invariants: rulesInvariants(game),
    inputs: fc.record({
      options: fc.array(fc.nat({ max: 60 }), {
        maxLength: referee.options.length === 0 ? 0 : 3,
      }),
      start: isAlwaysAlike ? fc.constant(0) : fc.nat({ max: DEALS }),
    }),
    observe: ({ actions, over, note, model }) => ({
      moves: actions.length,
      over,
      note,
      turn: over ? 'none' : referee.turn(model),
      ending: referee.verdict(model).reason ?? 'none',
    }),
    maxSteps: 20,
  });
}
