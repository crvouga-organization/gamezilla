import { present } from '@platform/assert-shared/present';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { CHESS_PLAYABLE } from '@product/chess-root-harness/chess-playable';
import type {
  PuzzleMoveAccepted,
  PuzzleMoveJudgement,
} from '@product/game-puzzle-shared/puzzle-judge';
import {
  advancePuzzleMove,
  judgePuzzleAction,
} from '@product/game-puzzle-shared/puzzle-judge';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import { setupPuzzle } from '@product/game-puzzle-shared/puzzle-setup';
import { actionsSolvePuzzle } from '@product/game-puzzle-shared/solved-line';
import {
  anyPick,
  chosen,
  nextPick,
} from '@product/game-scenarios-harness/draws';
import {
  legalSteps,
  menAt,
  written,
} from '@product/turn-game-scenarios-harness/chess-men';
import fc from 'fast-check';
import type { Judged, LinePuzzle, Solving } from './chess-lines';
import { identity, judged, madeLine, startedOn } from './chess-lines';
import type { Contract, Doubt } from './doubts';
import { doubtInvariant } from './doubts';

type JudgeAspect = 'judgement' | 'progress' | 'record';

export type ChessJudge = {
  readonly judge: typeof judgePuzzleAction;
  readonly advance: typeof advancePuzzleMove;
  readonly solves: typeof actionsSolvePuzzle;
};

type Session = {
  readonly judge: ChessJudge;
  readonly puzzle: LinePuzzle;
  readonly doubts: Doubt<JudgeAspect>[];
  model: Solving;
  position: string;
  line: readonly string[];
  index: number;
  answers: readonly string[];
  note: string;
};

type JudgeInput = {
  readonly puzzle: number;
  readonly shape: readonly number[];
};

const GAME: PuzzleGame = {
  rules: CHESS_PLAYABLE.shared.turnGame.rules,
  puzzles: present(
    CHESS_PLAYABLE.shared.turnGame.capabilities.puzzles,
    'chess offers puzzles'
  ),
};
const RECORDS: readonly LinePuzzle[] = [
  ...(CHESS_PLAYABLE.fixtures.puzzles ?? []),
  ...(CHESS_PLAYABLE.fixtures.morePuzzles ?? []),
].map(({ record: { id, position, line } }) => ({ id, position, line }));

export const SHIPPED_JUDGE: ChessJudge = {
  judge: judgePuzzleAction,
  advance: advancePuzzleMove,
  solves: actionsSolvePuzzle,
};

const SOLVE_RULES =
  'product/games/chess/specs/solve-chess-rules.feature: every legal solution counts';

const CONTRACTS: readonly Contract<JudgeAspect>[] = [
  {
    about: 'judgement',
    id: 'chess-puzzle.answers-are-judged-by-the-rules',
    contract:
      'A move is right when it mates, follows the line or only changes its order; other legal moves are wrong and illegal ones are refused.',
    evidence: 'the move and both judgements',
    basis: SOLVE_RULES,
    trust: 'proven',
  },
  {
    about: 'progress',
    id: 'chess-puzzle.the-line-goes-on-after-a-right-answer',
    contract:
      'After a right answer the opponent replies as in the line, and the puzzle is solved at its end or by mate.',
    evidence: 'the answers and both positions',
    basis: `${SOLVE_RULES}; product/games/chess/specs/solve-flow.feature`,
    trust: 'proven',
  },
  {
    about: 'record',
    id: 'chess-puzzle.the-same-answers-solve-it-again',
    contract:
      'The answers that solved a puzzle solve it when they are checked again, and unfinished ones do not.',
    evidence: 'the answers and both results',
    basis:
      'product/play/game-puzzle-shared/src/rate-puzzle-attempt-mutation.ts: a solved puzzle is checked again from its answers',
    trust: 'provisional',
  },
];

function started(judge: ChessJudge, puzzle: LinePuzzle): Session {
  const setup = setupPuzzle(GAME, puzzle.position, puzzle.line);
  const model = startedOn(puzzle);
  const doubts: Doubt<JudgeAspect>[] = [];
  const ready = setup.kind === 'ready';
  if (!ready || identity(menAt(setup.displayPosition)) !== identity(model.men))
    doubts.push({
      about: 'progress',
      claim: 'a puzzle does not open after the first move of its line',
      evidence: JSON.stringify({ puzzle, setup }),
    });
  return {
    judge,
    puzzle,
    doubts,
    model,
    position: ready ? setup.displayPosition : puzzle.position,
    line: puzzle.line,
    index: ready ? setup.solveIdx : 1,
    answers: [],
    note: 'opened',
  };
}

function doubt(
  session: Session,
  about: JudgeAspect,
  claim: string,
  evidence: unknown
): void {
  const { puzzle, answers } = session;
  session.doubts.push({
    about,
    claim,
    evidence: JSON.stringify({ puzzle, answers, evidence }),
  });
}

function expectedText(answer: Judged): string {
  if (answer.kind === 'illegal') return answer.kind;
  return answer.kind === 'wrong'
    ? `wrong: ${answer.action}`
    : `correct by ${answer.via}: ${answer.action} to ${answer.reached}`;
}

function givenText(verdict: PuzzleMoveJudgement): string {
  if (verdict.kind === 'illegal') return verdict.kind;
  return verdict.kind === 'wrong'
    ? `wrong: ${verdict.action}`
    : `correct by ${verdict.via}: ${verdict.action} to ${identity(menAt(verdict.position))}`;
}

function goOn(
  session: Session,
  accepted: PuzzleMoveAccepted,
  expected: Solving
): void {
  const { judge, index, puzzle, answers } = session;
  const next = judge.advance(GAME, index, accepted);
  const { action } = accepted;
  if (
    next === null ||
    next.solved !== expected.solved ||
    identity(menAt(next.position)) !== identity(expected.men)
  ) {
    doubt(
      session,
      'progress',
      'a right answer does not lead on as the line does',
      { action, next, expected: expected.solved }
    );
    return;
  }
  session.model = expected;
  session.position = next.position;
  session.index = next.idx;
  session.line = accepted.line;
  session.answers = [...answers, action];
  const actions = session.answers;
  const solved = judge.solves({ game: GAME, ...puzzle, actions });
  if (solved !== expected.solved)
    doubt(session, 'record', 'the same answers give another result', solved);
}

function answer(session: Session, action: string): void {
  const { judge, model, position, line, index } = session;
  const own = judged(model, action);
  const verdict = judge.judge({
    game: GAME,
    position,
    line,
    idx: index,
    solverSide: model.men.white ? 'white' : 'black',
    action,
  });
  const [given, expected] = [givenText(verdict), expectedText(own)];
  session.note = own.kind === 'correct' ? own.via : own.kind;
  if (given !== expected)
    doubt(session, 'judgement', 'an answer is judged against the rules', {
      action,
      given,
      expected,
    });
  else if (own.kind === 'correct' && verdict.kind === 'correct')
    goOn(session, verdict, own.next);
}

function open({ doubts, model }: Session): boolean {
  return doubts.length === 0 && !model.solved;
}

function answering(
  name: string,
  weight: number,
  choose: (session: Session, pick: number) => string
) {
  return defineAction<Session, [number]>({
    name,
    enabled: open,
    weight,
    sample: () => (rng) => [anyPick(rng)],
    act: (session, pick) => {
      answer(session, choose(session, pick));
    },
  });
}

function spelledOtherwise({ model: { line, at } }: Session, pick: number) {
  const expected = present(line[at], 'the expected answer');
  const castled = expected
    .replace(/^(e[18])g/, '$1h')
    .replace(/^(e[18])c/, '$1a');
  return chosen([expected.toUpperCase(), ` ${expected} `, castled], pick);
}

const ACTIONS = [
  answering('answerRight', 4, ({ model: { line, at } }) =>
    present(line[at], 'the expected answer')
  ),
  answering('answerRightOtherwiseSpelled', 1, spelledOtherwise),
  answering(
    'answerLaterMove',
    2,
    ({ model: { line, at } }, pick) =>
      line[at + 2] ?? chosen(line.slice(1), pick)
  ),
  answering('answerLegally', 3, ({ model: { men } }, pick) =>
    written(chosen(legalSteps(men), pick))
  ),
  answering('answerAnything', 1, ({ model: { men } }, pick) =>
    written({
      from: pick % 64,
      to: nextPick(pick) % 64,
      becomes: chosen(['', '', 'q', men.white ? 'n' : 'r'], nextPick(pick + 1)),
    })
  ),
  defineAction<Session>({
    name: 'startAgain',
    enabled: ({ doubts, answers }) => doubts.length === 0 && answers.length > 0,
    weight: 1,
    act: (session) => {
      Object.assign(session, started(session.judge, session.puzzle));
    },
  }),
];

function isJudgeInput(value: unknown): value is JudgeInput {
  return typeof value === 'object' && value !== null && 'shape' in value;
}

export function chessPuzzleTarget(
  judge: ChessJudge,
  suffix = ''
): ScenarioTarget {
  return systemTarget<Session>({
    id: `games/chess/puzzle${suffix}`,
    title: 'chess: puzzles judged against an independent chess model',
    domain: 'gameplay',
    sources: [
      'product/play/game-puzzle-shared',
      'product/games/chess/chess-puzzle-shared',
    ],
    mechanisms: ['model-based', 'invariant'],
    simulation:
      'Only the rules of chess and the judge of a puzzle line run. The feed, ratings and storage are left out.',
    system: defineSystem<Session, unknown>({
      name: 'puzzle-chess',
      create: (_session, input) => {
        const { puzzle, shape } = isJudgeInput(input)
          ? input
          : { puzzle: 0, shape: [] };
        const selected =
          shape.length === 0 ? chosen(RECORDS, puzzle) : madeLine(shape);
        return started(judge, selected);
      },
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: ACTIONS,
    }),
    invariants: CONTRACTS.map((contract) =>
      doubtInvariant<JudgeAspect, Session>(contract, 'one puzzle being solved')
    ),
    inputs: fc.record({
      puzzle: fc.nat({ max: 999 }),
      shape: fc.oneof(
        { weight: 1, arbitrary: fc.constant<number[]>([]) },
        {
          weight: 4,
          arbitrary: fc.array(fc.nat({ max: 999 }), {
            minLength: 3,
            maxLength: 30,
          }),
        }
      ),
    }),
    observe: ({ model, note, answers }) => ({
      at: model.at,
      solved: model.solved,
      answers: answers.length,
      note,
    }),
    maxSteps: 12,
  });
}
