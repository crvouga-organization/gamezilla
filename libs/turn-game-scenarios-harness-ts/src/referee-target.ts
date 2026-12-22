import { anyPick, nextPick } from '@libs/game-scenarios-harness-ts/draws';
import { rulesPackages } from '@libs/game-scenarios-harness-ts/rules-packages';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import type { GameRules } from '@pkgs/turn-game-shared-ts/game-rules';
import fc from 'fast-check';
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

function going<M>({ over, doubts }: Playout<M>): boolean {
  return !over && doubts.length === 0;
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
    enabled: ({ doubts, over, tried }) =>
      doubts.length === 0 && (!over || tried < AFTER_THE_END),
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

function actionsOf<M>(referee: Referee<M>) {
  return [
    ...sittingOut(referee),
    attempting<M>(),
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

const ASPECTS: Readonly<
  Record<
    Doubt['about'],
    Pick<SystemInvariant<unknown>, 'contract' | 'evidence' | 'trust'> & {
      readonly claim: string;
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
    trust: 'provisional',
  },
};

function invariantFor<M>(
  { subject, specs }: RefereedGame<M>,
  about: Doubt['about']
): SystemInvariant<Playout<M>> {
  const { claim, ...aspect } = ASPECTS[about];
  return {
    ...aspect,
    id: `${subject}.${claim}`,
    domain: 'gameplay',
    guarantee: 'safety',
    severity: 'critical',
    scope: 'one game played by its rules alone',
    timing: 'step',
    needs: [],
    basis: specs,
    check: ({ surface }) => {
      const found = surface.doubts.find((item) => item.about === about);
      if (found !== undefined)
        throw new BrokenContract(found.claim, found.evidence);
    },
  };
}

const FIRST: PlayoutInput = { options: [], start: 0 };

function isPlayoutInput(value: unknown): value is PlayoutInput {
  return typeof value === 'object' && value !== null && 'start' in value;
}

export function refereeTarget<M>(
  game: RefereedGame<M>,
  suffix = ''
): ScenarioTarget {
  const { rules, referee } = game;
  const aspects: readonly Doubt['about'][] = [
    'offers',
    'refusals',
    'board',
    'ending',
    ...(referee.mirror === undefined ? [] : (['mirror'] as const)),
  ];
  return systemTarget<Playout<M>>({
    id: `games/${game.id}/rules${suffix}`,
    title: `${game.name}: the rules of play against an independent referee`,
    domain: 'gameplay',
    sources: rulesPackages(rules),
    mechanisms: ['model-based', 'invariant', 'metamorphic'],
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
    invariants: aspects.map((about) => invariantFor(game, about)),
    inputs: fc.record({
      options: fc.array(fc.nat({ max: 60 }), {
        maxLength: referee.options.length === 0 ? 0 : 3,
      }),
      start:
        referee.starts === undefined ? fc.constant(0) : fc.nat({ max: 60 }),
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
