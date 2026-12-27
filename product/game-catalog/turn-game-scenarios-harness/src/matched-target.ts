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
import type { RegisteredGame } from '@platform/turn-game-shared/game-rules';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  anyPick,
  nextPick,
  pickBelow,
} from '@product/game-scenarios-harness/draws';
import { afterGameFault } from '@product/game-scenarios-harness/recovery';
import { rulesPackages } from '@product/game-scenarios-harness/rules-packages';
import fc from 'fast-check';
import type { Match, MatchDoubt } from './matched-play';
import {
  going,
  newMatch,
  playMatched,
  recoverMatch,
  retryMatched,
  tryMatched,
} from './matched-play';
import type { Playout, Referee } from './referee';
import { legalAction, openPlayout } from './referee';
import type { RefereedGame } from './referee-target';

const AFTER_THE_END = 3;
const LONG_RUN = 120;

type Choose<M> = (playout: Playout<M>, pick: number) => string | null;

function playSome<M>(
  match: Match<M>,
  count: number,
  pick: number,
  choose: Choose<M>
): void {
  let next = pick;
  for (let ply = 0; ply < count && going(match); ply += 1) {
    const action = choose(match.playout, next);
    if (action === null) return;
    playMatched(match, action);
    next = nextPick(next);
  }
  match.note = 'played on';
}

function eagerAction<M>(playout: Playout<M>, pick: number): string | null {
  return (
    playout.referee.nearer(playout.model, pick) ?? legalAction(playout, pick)
  );
}

function actionsOf<M>({ idle, longRun = LONG_RUN }: Referee<M>) {
  return [
    ...(idle === undefined
      ? []
      : [
          defineAction<Match<M>, [number]>({
            name: 'sitOut',
            enabled: going,
            weight: 2,
            sample: () => (rng) => [2 + (anyPick(rng) % 8)],
            act: (match, count) =>
              playSome(match, count, 0, ({ model }) => idle(model)),
          }),
        ]),
    defineAction<Match<M>, [number, number]>({
      name: 'playOn',
      enabled: going,
      weight: 2,
      sample: () => (rng) => [
        1 + pickBelow(Math.ceil(longRun / 2), anyPick(rng)),
        anyPick(rng),
      ],
      act: (match, count, pick) => playSome(match, count, pick, legalAction),
    }),
    defineAction<Match<M>, [number, number]>({
      name: 'race',
      enabled: going,
      weight: 3,
      sample: () => (rng) => [
        1 + pickBelow(longRun, anyPick(rng)),
        anyPick(rng),
      ],
      act: (match, count, pick) => playSome(match, count, pick, eagerAction),
    }),
    defineAction<Match<M>, [number]>({
      name: 'retryMove',
      enabled: (match) =>
        match.orders.length > 0 && match.tried < AFTER_THE_END,
      sample: () => (rng) => [anyPick(rng)],
      act: retryMatched,
    }),
    defineAction<Match<M>, [number]>({
      name: 'tryWrongMove',
      enabled: (match) =>
        going(match) || (match.playout.over && match.tried < AFTER_THE_END),
      weight: 2,
      sample: () => (rng) => [anyPick(rng)],
      act: tryMatched,
    }),
  ];
}

const ASPECTS: Readonly<
  Record<
    MatchDoubt['about'],
    Pick<SystemInvariant<unknown>, 'contract' | 'evidence' | 'basis'> & {
      readonly id: string;
    }
  >
> = {
  revision: {
    id: 'matched-play.one-revision-per-move',
    contract:
      'Every accepted move advances the revision once. Refused moves and retries leave the stored game unchanged.',
    evidence:
      'the revision and move count or the game before and after a refusal',
    basis: 'product/play/specs/matched-game-turns.feature',
  },
  accepts: {
    id: 'matched-play.accepts-every-legal-move',
    contract:
      'A legal move by the person to move is accepted, also when it ends the game.',
    evidence: 'the move, the position and the refusal or error',
    basis:
      'product/play/specs/matched-game-turns.feature, "Only a move the game allows, by the person whose turn it is, changes the board"',
  },
  shows: {
    id: 'matched-play.shows-what-the-rules-give',
    contract:
      'After every move a matched game shows the position, the turn and the winners the rules of the game give.',
    evidence: 'the moves and both answers',
    basis:
      'product/play/specs/matched-game-turns.feature and product/play/specs/shared-victories.feature, "Every side sharing the best result is shown as a winner"',
  },
  refuses: {
    id: 'matched-play.refuses-wrong-moves',
    contract:
      'A move by another person, for an older or newer position, against the rules or after the end is refused with a reason.',
    evidence: 'the move, who sent it and the reply',
    basis:
      'product/play/specs/matched-game-turns.feature, "never moves the board twice"',
  },
};

function invariantFor<M>(
  about: MatchDoubt['about']
): SystemInvariant<Match<M>> {
  return {
    ...ASPECTS[about],
    domain: 'matchmaking',
    guarantee: 'safety',
    severity: 'critical',
    scope: 'one matched game from the first move to its result',
    timing: 'step',
    trust: 'proven',
    needs: [],
    check: ({ surface }) => {
      const found = surface.doubts.find((item) => item.about === about);
      if (found !== undefined)
        throw new BrokenContract(found.claim, found.evidence);
    },
  };
}

function startOf(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

const MATCHED_FAULTS = {
  retryMove: {
    fault: 'retry',
    level: 'ordinary',
    boundary: 'device to matched game',
    contract:
      'A second device can repeat a previously accepted move at its original revision.',
  },
} as const;

function matchedInvariants<M>(): readonly SystemInvariant<Match<M>>[] {
  return [
    ...(['accepts', 'shows', 'refuses', 'revision'] as const).map((about) =>
      invariantFor<M>(about)
    ),
    afterGameFault<Match<M>>({
      id: 'matched-play.keeps-the-game-after-a-retry',
      scope: 'a matched game after a stale move and any later play',
      contract:
        'The stored game keeps the accepted moves and deal after a retry, and an unfinished game still takes the next legal turn exactly once.',
      basis:
        'product/play/specs/matched-game-turns.feature and product/play/game-matchmaking-shared/tests/multiplayer-hands.test.ts',
      evidence:
        'the first wrong recorded move, deal revision, or disagreement with the referee after continued play',
      check: recoverMatch,
    }),
  ];
}

export function matchedTarget<M>(
  game: RefereedGame<M>,
  registered: RegisteredGame,
  suffix = '',
  play?: Match<M>['play']
): SystemTarget<Match<M>> {
  const { rules } = game;
  const referee = {
    ...game.referee,
    options: [],
    starts: [
      rules.matchedInitial?.() ?? rules.initial(),
      ...(game.referee.lateStarts ?? []),
    ],
  };
  const games = createTurnGames([registered]);
  return systemTarget<Match<M>>({
    id: `games/${game.id}/matched${suffix}`,
    title: `${game.name}: a matched game from the first move to its result`,
    domain: 'matchmaking',
    sources: ['product/play/game-matchmaking-shared', ...rulesPackages(rules)],
    mechanisms: ['model-based', 'invariant', 'fault-injection'],
    faults: MATCHED_FAULTS,
    watchFaults: directFaults((match: Match<M>) => ({
      retryMove: {
        phase: 'retry',
        choices: match.tried < AFTER_THE_END ? match.orders.length : 0,
        evidence: match.retries,
      },
    })),
    simulation:
      'The rules and the decision of a matched move run. The database, clocks, ratings and the network are left out.',
    system: defineSystem<Match<M>, unknown>({
      name: `matched-${game.id}`,
      create: (_session, args) =>
        newMatch(
          openPlayout(rules, referee, { options: [], start: startOf(args) }),
          games,
          play
        ),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: actionsOf(referee),
    }),
    invariants: matchedInvariants<M>(),
    inputs: fc.nat({ max: 1_000 }),
    observe: ({ game: { outcome, revision }, note }) => ({
      outcome,
      moves: revision,
      note,
    }),
    maxSteps: 20,
  });
}
