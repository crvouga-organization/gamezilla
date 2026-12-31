import { t } from '@lingui/core/macro';
import { useTimers } from '@platform/clock-client/solid';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import type { Run } from '@product/chess-puzzle-shared/study-run';
import { board960, line960 } from '@product/chess-rules-shared/chess960';
import {
  chess960Fen,
  isChess960,
} from '@product/chess-rules-shared/chess960-position';
import {
  isDrawnPosition,
  positionStatus,
} from '@product/chess-rules-shared/moves';
import { isSquare } from '@product/chess-rules-shared/squares';
import { parseUci } from '@product/chess-rules-shared/uci';
import { type Variant, variantLine } from '@product/chess-rules-shared/variant';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import {
  continuations,
  type Entry,
  MAX_PLIES,
  type StudyBook,
  type StudyPath,
  sameLine,
  startsWith,
  type TrainingSide,
} from './study-book';
import { firstSide, play, type StudyMove, trace } from './study-lines';
import type { MoveNote } from './study-notes';

export type Rehearsal = {
  readonly remaining: readonly Entry[];
  readonly total: number;
  readonly side: TrainingSide;
};

export type Session = {
  readonly run?: Run;
  readonly variant?: Variant | undefined;
  readonly rehearsal?: Rehearsal;
  readonly line: PracticeLine;
  readonly practice: boolean;
  readonly resume?: boolean;
  readonly temporary?: boolean;
};

export function analysis(
  position: string,
  actions: readonly string[] = [],
  variant?: Variant
): Session {
  return {
    practice: false,
    resume: true,
    variant,
    line: { position, actions, title: t`Analysis board`, explanation: '' },
  };
}

/** The analysis board of a game position, by the rules that game was played by. */
export function gameAnalysis(position: string): Session {
  return isChess960(position)
    ? analysis(chess960Fen(position), [], 'Chess960')
    : analysis(position);
}

export function squares(action: string) {
  const move = parseUci(action);
  if (!move || !isSquare(move.from) || !isSquare(move.to)) return null;
  return { from: move.from, to: move.to };
}

function situation(state: LineState) {
  const check = state.boardStatus();
  if (check?.isCheckmate) return t`Checkmate`;
  if (check?.isStalemate) return t`Stalemate`;
  if (check?.isDraw) return t`Draw`;
  if (check?.isCheck)
    return firstSide(state.fen()) === 'white'
      ? t`White in check`
      : t`Black in check`;
  return '';
}

export function useStudyPosition(
  position: string,
  initial: readonly StudyMove[],
  variant?: Variant
) {
  const [moves, setMoves] = createSignal(initial);
  const [revision, bump] = createSignal(0);
  const start = variant === 'Chess960' ? board960(position) : position;
  const fen = () => moves().at(-1)?.fen ?? start;
  const path = createMemo(() => ({
    position,
    actions: moves().map((move) => move.uci),
  }));
  const boardStatus = createMemo(() => {
    const last = moves().at(-1);
    if (last?.isDraw !== undefined) return last;
    const check = positionStatus(fen());
    return check && { ...check, isDraw: !variant && isDrawnPosition(fen()) };
  });
  const outcome = createMemo(() =>
    variant ? variantLine(position, path().actions, variant) : null
  );
  const replace = (next: readonly StudyMove[]) => {
    setMoves(next);
    bump((n) => n + 1);
  };
  const nextMove = (uci: string) =>
    variant === 'Chess960'
      ? line960(position, [...path().actions, uci])?.moves.at(-1)
      : play(fen(), uci);
  return {
    variant,
    moves,
    revision,
    fen,
    path,
    boardStatus,
    outcome,
    replace,
    nextMove,
    setMoves,
  };
}

export { savedBranches } from './study-entries';

function useLineState(session: Session, book: StudyBook) {
  const { line, rehearsal } = session;
  const opening =
    rehearsal && rehearsal.side !== firstSide(line.position)
      ? trace(line.position, line.actions.slice(0, 1))
      : [];
  const initial = !session.resume
    ? opening
    : session.variant === 'Chess960'
      ? (line960(line.position, line.actions)?.moves ?? [])
      : trace(line.position, line.actions);
  const board = useStudyPosition(line.position, initial, session.variant);
  const { moves, path, fen } = board;
  const flipped = () =>
    (rehearsal?.side ?? firstSide(line.position)) === 'black';
  const matching = (next = path()) =>
    rehearsal?.remaining.find((entry) => startsWith(entry, next));
  const choices = createMemo(() =>
    session.practice || session.variant
      ? []
      : continuations(book.entries(), path(), fen())
  );
  const append = (move: StudyMove) => {
    const next = [...moves(), move];
    board.setMoves(next);
    if (!session.practice && !session.variant)
      book.save({
        position: line.position,
        actions: next.map((m) => m.uci),
        result: 'branch',
      });
  };
  return {
    line,
    rehearsal,
    opening,
    temporary: session.temporary ? initial : undefined,
    ...board,
    choices,
    matching,
    append,
    flipped,
  };
}

type LineState = ReturnType<typeof useLineState>;

function useReply(state: LineState) {
  const timers = useTimers();
  const [waiting, setWaiting] = createSignal(false);
  let handle: unknown;
  const cancel = () => {
    if (handle !== undefined) timers.clearTimeout(handle);
    handle = undefined;
    setWaiting(false);
  };
  onCleanup(cancel);
  const respond = (reply: StudyMove, finish: () => void) => {
    setWaiting(true);
    handle = timers.setTimeout(() => {
      handle = undefined;
      state.append(reply);
      setWaiting(false);
      finish();
    }, 480);
  };
  return { waiting, cancel, respond };
}

function useFeedback(state: LineState, book: StudyBook) {
  const cues = useGameCuePort();
  const [assisted, setAssisted] = createSignal(false);
  const [hint, setHint] = createSignal(false);
  const [feedback, setFeedback] = createSignal('');
  const [done, setDone] = createSignal(false);
  const answer = () =>
    (state.matching() ?? state.line).actions[state.moves().length];
  const record = (solved: boolean) => {
    if (state.rehearsal) return;
    const result = solved ? 'solved' : 'retry';
    book.recordAttempt({ ...state.line, result });
  };
  const finish = () => {
    setDone(true);
    setFeedback(
      assisted()
        ? t`Line complete. Try it again without help.`
        : t`Solved without help.`
    );
    cues.play('puzzle-solved');
    if (!assisted()) {
      record(true);
      state.line.onSolved?.();
    }
  };
  const assist = () => {
    if (!assisted()) record(false);
    setAssisted(true);
  };
  const reset = () => {
    state.replace(state.opening);
    setHint(false);
    setFeedback('');
    setAssisted(false);
    setDone(false);
  };
  const reveal = () => {
    assist();
    setHint(true);
    const next = play(state.fen(), answer() ?? '');
    if (next) {
      setFeedback(t`Look for ${next.san}.`);
      cues.play('puzzle-hint');
    }
  };
  return {
    cues,
    done,
    assisted,
    feedback,
    assist,
    finish,
    setFeedback,
    setHint,
    reset,
    reveal,
    arrow: () => (hint() ? squares(answer() ?? '') : null),
  };
}
function practiceContinuation(state: LineState, move: StudyMove) {
  if (!state.rehearsal)
    return move.isCheckmate ||
      move.uci === state.line.actions[state.moves().length]
      ? state.line
      : undefined;
  const path = state.path();
  const next = { ...path, actions: [...path.actions, move.uci] };
  return state.matching(next);
}

function attemptPractice(
  state: LineState,
  feedback: ReturnType<typeof useFeedback>,
  reply: ReturnType<typeof useReply>,
  move: StudyMove
) {
  const index = state.moves().length;
  const actions = practiceContinuation(state, move)?.actions;
  if (!actions) {
    state.replace(state.moves());
    feedback.assist();
    feedback.setFeedback(
      state.rehearsal
        ? t`No remaining line follows ${move.san}. Try another move.`
        : t`${move.san} is legal. Try another move.`
    );
    feedback.cues.play('puzzle-wrong');
    return;
  }
  state.append(move);
  feedback.setHint(false);
  feedback.setFeedback('');
  if (move.isCheckmate || !actions[index + 1]) {
    feedback.finish();
    return;
  }
  feedback.cues.play('puzzle-correct');
  const next = play(move.fen, actions[index + 1] ?? '');
  if (next)
    reply.respond(next, () => {
      if (!actions[index + 2]) feedback.finish();
    });
}

function useTraining(
  state: LineState,
  feedback: ReturnType<typeof useFeedback>,
  book: StudyBook
) {
  const run = state.rehearsal;
  if (!run) return;
  const identified = () => {
    const assisted = feedback.assisted();
    if (!assisted && !feedback.done()) return undefined;
    const path = state.path();
    const candidates = run.remaining.filter((entry) => startsWith(entry, path));
    const entry = candidates[0];
    if (!entry || candidates.length !== 1) return undefined;
    return { entry, assisted };
  };
  createEffect(identified, (result) => {
    if (result)
      book.train(
        result.entry,
        run.side,
        result.assisted ? 'review' : 'mastered'
      );
  });
}

function useDrill(state: LineState, book: StudyBook, practice: boolean) {
  const reply = useReply(state);
  const feedback = useFeedback(state, book);
  useTraining(state, feedback, book);
  const interactive = () =>
    !state.outcome()?.result &&
    !reply.waiting() &&
    !feedback.done() &&
    state.moves().length < MAX_PLIES;
  const attempt = (action: string) => {
    if (!interactive()) return;
    const move = state.nextMove(action);
    if (!move) return;
    if (!practice) state.append(move);
    else attemptPractice(state, feedback, reply, move);
  };
  return {
    attempt,
    done: feedback.done,
    assisted: feedback.assisted,
    feedback: feedback.feedback,
    waiting: reply.waiting,
    interactive,
    reset: () => {
      if (state.rehearsal && feedback.done() && !feedback.assisted()) return;
      reply.cancel();
      feedback.reset();
    },
    arrow: feedback.arrow,
    reveal: feedback.reveal,
  };
}
function useVariation(state: LineState, book: StudyBook, practice: boolean) {
  const [preferred, setPreferred] = createSignal<readonly StudyMove[]>([]);
  const variation = createMemo(() => {
    const moves = state.moves();
    if (practice || state.variant) return moves;
    const path = state.path();
    const continues = (entry: Entry) =>
      entry.result === 'branch' &&
      entry.actions.length > moves.length &&
      startsWith(entry, path);
    const branches = book.entries().filter(continues);
    const active = preferred();
    if (
      branches.some(
        (entry) =>
          entry.actions.length === active.length &&
          entry.actions.every((action, i) => action === active[i]?.uci)
      )
    )
      return active;
    if (state.temporary && startsWith(state.line, path)) return state.temporary;
    for (const branch of branches) {
      const tail = trace(state.fen(), branch.actions.slice(moves.length));
      if (tail.length) return [...moves, ...tail];
    }
    return moves;
  });
  const jump = (ply: number) => {
    const line = variation();
    if (
      practice ||
      !Number.isInteger(ply) ||
      ply < 0 ||
      ply > line.length ||
      ply === state.moves().length
    )
      return;
    setPreferred(line);
    state.replace(line.slice(0, ply));
  };
  const branch = createMemo(() => {
    if (practice || state.variant) return undefined;
    const path = {
      position: state.line.position,
      actions: variation().map((move) => move.uci),
    };
    return book
      .entries()
      .find((entry) => entry.result === 'branch' && startsWith(entry, path));
  });
  return { variation, jump, branch };
}

function savedBranch(book: StudyBook, path: StudyPath) {
  return book
    .entries()
    .find((entry) => entry.result === 'branch' && sameLine(entry, path));
}

function lineTraining(state: LineState, book: StudyBook) {
  const drawnRoot = !state.variant && isDrawnPosition(state.line.position);
  const playable = createMemo(() => {
    const moves = state.moves();
    return (
      !drawnRoot &&
      moves.length > 0 &&
      !moves.some((move, index) => index < moves.length - 1 && move.isDraw)
    );
  });
  const practiceLine = (replies: boolean): Session => {
    const path = state.path();
    const position = replies
      ? (state.moves()[0]?.fen ?? path.position)
      : path.position;
    const saved = savedBranch(book, path);
    if (saved)
      return {
        practice: true,
        line: { ...path, title: saved.lineName ?? t`My line`, explanation: '' },
        rehearsal: {
          side: firstSide(position),
          remaining: [saved],
          total: 1,
        },
      };
    const line = {
      position,
      actions: replies ? path.actions.slice(1) : path.actions,
      title: t`My line`,
      explanation: t`You reproduced your variation.`,
    };
    book.save({ ...line, result: 'retry' });
    return { line, practice: true };
  };
  return { playable, practiceLine };
}

export function useStudySession(session: Session, book: StudyBook) {
  const state = useLineState(session, book);
  const drill = useDrill(state, book, session.practice);
  const { variation, jump, branch } = useVariation(
    state,
    book,
    session.practice
  );
  return {
    ...state,
    ...lineTraining(state, book),
    variation,
    jump,
    branch,
    annotate: (note: MoveNote) => {
      if (branch()) book.annotate(state.path(), note);
    },
    status: createMemo(() => {
      if (!session.variant) return situation(state);
      const result = state.outcome()?.result;
      if (result === 'w') return t`White wins`;
      if (result === 'b') return t`Black wins`;
      return result === 'draw' ? t`Draw` : '';
    }),
    ...drill,
    nextReview: () => {
      if (!state.rehearsal || !drill.done() || drill.assisted()) return;
      return savedBranch(book, state.path())?.schedule?.[state.rehearsal.side]
        ?.due;
    },
    practice: session.practice,
    browse: (direction: 'back' | 'start' | 'forward' | 'end') => {
      if (session.practice) {
        if (direction === 'start' || direction === 'back') drill.reset();
        return;
      }
      if (direction === 'start') jump(0);
      else if (direction === 'end') jump(variation().length);
      else jump(state.moves().length + (direction === 'back' ? -1 : 1));
    },
  };
}

export type StudyState = ReturnType<typeof useStudySession>;

const notationCache = new WeakMap<Entry, string>();

export function lineNotation(entry: Entry) {
  let san = notationCache.get(entry);
  if (san === undefined) {
    san = trace(entry.position, entry.actions)
      .map((move) => move.san)
      .join(' ');
    notationCache.set(entry, san);
  }
  return { notation: san || t`Unavailable line`, available: !!san };
}
