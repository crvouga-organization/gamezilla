import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { chosen } from '@product/game-scenarios-harness/draws';
import { rulesPackages } from '@product/game-scenarios-harness/rules-packages';
import fc from 'fast-check';
import type { Attempt, AttemptAspect, PuzzleGame } from './attempt';
import { isOnTheLine, isSolved, openPuzzle } from './attempt';
import { ATTEMPT_ACTIONS } from './attempt-actions';
import { RECOVERED_ATTEMPT } from './attempt-recovery';
import type { Contract } from './doubts';
import { doubtInvariant } from './doubts';

type AttemptInput = {
  readonly puzzle: number;
  readonly shape: readonly number[];
};

const KEPT_ACTIONS =
  'product/game-catalog/puzzle-scenarios-harness/tests/kept-actions.test.ts';
const KEEP_ATTEMPTS = 'product/puzzles/specs/keep-attempts.feature';
const PUZZLE_CONTENT =
  'platform/turn-game/turn-game-shared/src/game-puzzle-packs.ts';

const CONTRACTS: readonly Contract<AttemptAspect>[] = [
  {
    about: 'positions',
    id: 'puzzle.undo-and-redo-return-the-kept-positions',
    contract:
      'Undo returns to the preceding kept position and redo restores the one before the undo.',
    evidence: 'the actions, the shown and the kept position',
    basis: KEEP_ATTEMPTS,
    trust: 'proven',
  },
  {
    about: 'choices',
    id: 'puzzle.a-new-action-replaces-the-redo-choice',
    contract:
      'A different action after undo replaces the redo choice; nothing else adds or removes one.',
    evidence: 'the actions and the number of positions',
    basis: KEEP_ATTEMPTS,
    trust: 'proven',
  },
  {
    about: 'refusals',
    id: 'puzzle.refused-commands-change-nothing',
    contract:
      'A refused action, an undo at the start and a redo at the end say why and leave the attempt unchanged.',
    evidence: 'the command and the answer',
    basis: KEEP_ATTEMPTS,
    trust: 'proven',
  },
  {
    about: 'reopening',
    id: 'puzzle.reopening-keeps-the-attempt',
    contract:
      'Reopening a saved attempt gives the same position and the same earlier and later ones.',
    evidence: 'the actions and the first position that differs',
    basis: KEEP_ATTEMPTS,
    trust: 'proven',
  },
  {
    about: 'incomplete',
    id: 'puzzle.incomplete-history-is-refused',
    contract:
      'A truncated attempt or one missing the current position or a required keyframe cannot be reopened.',
    evidence: 'the incomplete history that was accepted',
    basis:
      'product/play/game-puzzle-shared/tests/attempt-history-compaction.property.test.ts',
    trust: 'proven',
  },
  {
    about: 'replay',
    id: 'puzzle.same-actions-give-the-same-position',
    contract:
      'Playing the kept actions again from the start gives the position on the board.',
    evidence: 'the actions and both positions',
    basis: KEPT_ACTIONS,
    trust: 'proven',
  },
  {
    about: 'validity',
    id: 'puzzle.every-reached-position-is-valid',
    contract: 'Every position reached by accepted actions is a valid one.',
    evidence: 'the actions and the position',
    basis: KEPT_ACTIONS,
    trust: 'proven',
  },
  {
    about: 'solution',
    id: 'puzzle.the-known-solution-completes-the-puzzle',
    contract:
      'The solution bundled with a puzzle can be played and completes it.',
    evidence: 'the refused action or the last position',
    basis: `${PUZZLE_CONTENT}: a bundled puzzle has a witness that completes it`,
    trust: 'proven',
  },
  {
    about: 'hints',
    id: 'puzzle.hints-lead-to-the-solution',
    contract:
      'While a puzzle can be solved there is a hint, it can be played, and the hints finish the puzzle.',
    evidence: 'the position and the hint',
    basis: KEPT_ACTIONS,
    trust: 'proven',
  },
  {
    about: 'counting',
    id: 'puzzle.counts-moves-and-hints-truly',
    contract:
      'The number of moves is the number of actions taken, hints are counted, and nobody needs fewer moves than the best possible number.',
    evidence: 'the actions and both numbers',
    basis: KEPT_ACTIONS,
    trust: 'proven',
  },
];

function refereed({
  id,
  guide,
}: PuzzleGame): readonly Contract<'rules' | 'completion'>[] {
  if (guide.referee === undefined) return [];
  const { basis } = guide.referee;
  return [
    {
      about: 'rules',
      id: `${id}.actions-follow-the-rules-of-the-puzzle`,
      contract:
        'An action is accepted exactly when the rules allow it, leads to the position they give, and is otherwise refused with the rule it breaks.',
      evidence: 'the actions and both positions',
      basis,
      trust: 'proven',
    },
    {
      about: 'completion',
      id: `${id}.is-complete-exactly-when-the-rules-say`,
      contract: 'A puzzle is complete exactly when the rules say so.',
      evidence: 'the actions and the position',
      basis,
      trust: 'proven',
    },
  ];
}

function isAttemptInput(value: unknown): value is AttemptInput {
  return typeof value === 'object' && value !== null && 'shape' in value;
}

function begun(game: PuzzleGame, input: unknown): Attempt {
  const { puzzle, shape } = isAttemptInput(input)
    ? input
    : { puzzle: 0, shape: [] };
  const { made } = game.guide;
  const selected =
    made === undefined || shape.length === 0
      ? chosen(game.puzzles, puzzle)
      : made(shape);
  return {
    ...openPuzzle(game, selected),
    game,
    puzzle: selected,
    doubts: [],
    note: 'opened',
    interrupted: [],
  };
}

const SHAPES = fc.oneof(
  fc.constant<number[]>([]),
  fc.array(fc.nat({ max: 999 }), { minLength: 8, maxLength: 60 })
);

const attemptFaults = directFaults((attempt: Attempt) => ({
  openIncompleteSave: {
    phase: 'recovery',
    choices: attempt.doubts.length === 0 ? 4 : 0,
    evidence: attempt.interrupted.length,
  },
}));

export function attemptTarget(game: PuzzleGame, suffix = ''): ScenarioTarget {
  const { id, guide } = game;
  return systemTarget<Attempt>({
    id: `games/${id}/puzzle${suffix}`,
    title: `${id}: one attempt at a puzzle, with undo, redo, hints and reopening`,
    domain: 'gameplay',
    sources: [
      ...rulesPackages({ id }),
      'product/play/game-puzzle-shared',
      'product/game-catalog/puzzle-models-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'differential', 'fault-injection'],
    watchFaults: attemptFaults,
    faults: {
      openIncompleteSave: {
        fault: 'partial-completion',
        level: 'harsh',
        boundary: 'saved puzzle history to attempt decoder',
        contract:
          'A partial save can lose the end of the record or a required position.',
      },
    },
    simulation:
      'Only the rules of the puzzle and the history of the attempt run. Accounts, publication and storage are left out.',
    system: defineSystem<Attempt, unknown>({
      name: `puzzle-${id}`,
      create: (_session, input) => begun(game, input),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: ATTEMPT_ACTIONS,
    }),
    invariants: [
      ...[...CONTRACTS, ...refereed(game)].map((contract) =>
        doubtInvariant<AttemptAspect, Attempt>(
          contract,
          'one attempt at one puzzle'
        )
      ),
      RECOVERED_ATTEMPT,
    ],
    inputs: fc.record({
      puzzle: fc.nat({ max: 9_999 }),
      shape: guide.made === undefined ? fc.constant<number[]>([]) : SHAPES,
    }),
    observe: (attempt) => ({
      actions: Math.ceil(attempt.cursor / 8),
      later: attempt.kept.length - 1 > attempt.cursor,
      solved: isSolved(attempt),
      onTheLine: isOnTheLine(attempt),
      note: attempt.note,
    }),
    maxSteps: 16,
  });
}
