import { t } from '@lingui/core/macro';
import {
  isDrawnPosition,
  positionStatus,
} from '@pkgs/chess-rules-shared-ts/moves';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { parseUci } from '@pkgs/chess-rules-shared-ts/uci';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import {
  continuations,
  type Entry,
  MAX_PLIES,
  type StudyBook,
  sameLine,
  startsWith,
  type TrainingSide,
} from './study-book';
import {
  firstSide,
  type Progress,
  play,
  type StudyMove,
  trace,
  useTrainingFilter,
} from './study-lines';
import type { MoveNote } from './study-notes';

export type Rehearsal = {
  readonly remaining: readonly Entry[];
  readonly total: number;
  readonly side: TrainingSide;
};

export type Session = {
  readonly rehearsal?: Rehearsal;
  readonly line: PracticeLine;
  readonly practice: boolean;
  readonly resume?: boolean;
  readonly temporary?: boolean;
};

export function squares(action: string) {
  const move = parseUci(action);
  if (!move || !isSquare(move.from) || !isSquare(move.to)) return null;
  return { from: move.from, to: move.to };
}

function situation(fen: string) {
  const check = positionStatus(fen);
  if (check?.isCheckmate) return t`Checkmate`;
  if (check?.isStalemate) return t`Stalemate`;
  if (isDrawnPosition(fen)) return t`Draw`;
  if (check?.isCheck)
    return fen.split(' ')[1] === 'w' ? t`White in check` : t`Black in check`;
  return '';
}

function useLineState(session: Session, book: StudyBook) {
  const { line, rehearsal } = session;
  const opening =
    rehearsal && rehearsal.side !== firstSide(line.position)
      ? trace(line.position, line.actions.slice(0, 1))
      : [];
  const initial = session.resume ? trace(line.position, line.actions) : opening;
  const [moves, setMoves] = createSignal<readonly StudyMove[]>(initial);
  const [revision, setRevision] = createSignal(0);
  const flipped = () =>
    (opening[0]?.fen ?? line.position).split(' ')[1] === 'b';
  const fen = () => moves().at(-1)?.fen ?? line.position;
  const path = () => ({
    position: line.position,
    actions: moves().map((m) => m.uci),
  });
  const matching = (next = path()) =>
    rehearsal?.remaining.find((entry) => startsWith(entry, next));
  const choices = createMemo(() =>
    session.practice ? [] : continuations(book.entries(), path(), fen())
  );
  const replace = (next: readonly StudyMove[]) => {
    setMoves(next);
    setRevision((n) => n + 1);
  };
  const append = (move: StudyMove) => {
    const next = [...moves(), move];
    setMoves(next);
    if (!session.practice)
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
    moves,
    revision,
    fen,
    path,
    choices,
    matching,
    replace,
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
    if (!state.rehearsal)
      book.save({ ...state.line, result: solved ? 'solved' : 'retry' });
  };
  const finish = () => {
    setDone(true);
    setFeedback(
      assisted()
        ? t`Line complete. Try it again without help.`
        : t`Solved without help.`
    );
    cues.play('puzzle-solved');
    record(!assisted());
    if (!assisted()) state.line.onSolved?.();
  };
  const assist = () => {
    setAssisted(true);
    record(false);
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
  const path = state.path();
  if (!state.rehearsal)
    return move.mate || move.uci === state.line.actions[path.actions.length]
      ? state.line
      : undefined;
  const next = { ...path, actions: [...path.actions, move.uci] };
  return state.matching(next);
}

function attemptPractice(args: {
  readonly state: LineState;
  readonly feedback: ReturnType<typeof useFeedback>;
  readonly reply: ReturnType<typeof useReply>;
  readonly cues: ReturnType<typeof useGameCuePort>;
  readonly move: StudyMove;
}) {
  const { state, feedback, reply, cues, move } = args;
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
    cues.play('puzzle-wrong');
    return;
  }
  state.append(move);
  feedback.setHint(false);
  feedback.setFeedback('');
  if (move.mate || !actions[index + 1]) {
    feedback.finish();
    return;
  }
  cues.play('puzzle-correct');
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
    return { entry, assisted, black: state.flipped() };
  };
  createEffect(identified, (result) => {
    if (result)
      book.train(
        result.entry,
        result.black ? 'black' : 'white',
        result.assisted ? 'review' : 'mastered'
      );
  });
}

function useDrill(state: LineState, book: StudyBook, practice: boolean) {
  const cues = useGameCuePort();
  const reply = useReply(state);
  const feedback = useFeedback(state, book);
  useTraining(state, feedback, book);
  const interactive = () =>
    !reply.waiting() && !feedback.done() && state.moves().length < MAX_PLIES;
  const attempt = (action: string) => {
    if (!interactive()) return;
    const move = play(state.fen(), action);
    if (!move) return;
    if (!practice) state.append(move);
    else attemptPractice({ state, feedback, reply, cues, move });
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
    if (practice) return moves;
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
    if (practice) return undefined;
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

function lineTraining(state: LineState, book: StudyBook) {
  const playable = createMemo(() => {
    const moves = state.moves();
    return (
      moves.length > 0 &&
      !isDrawnPosition(state.line.position) &&
      !moves.some(
        (move, i) => i + 1 < moves.length && isDrawnPosition(move.fen)
      )
    );
  });
  const practiceLine = (replies: boolean): Session => {
    const path = state.path();
    const position = replies
      ? (state.moves()[0]?.fen ?? path.position)
      : path.position;
    const saved = book
      .entries()
      .find((entry) => entry.result === 'branch' && sameLine(entry, path));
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
    status: createMemo(() => situation(state.fen())),
    ...drill,
    nextReview: () => {
      if (!state.rehearsal || !drill.done() || drill.assisted()) return;
      const path = state.path();
      const line = book
        .entries()
        .find((entry) => entry.result === 'branch' && sameLine(entry, path));
      return line?.schedule?.[state.flipped() ? 'black' : 'white']?.due;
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

function normalize(value: string) {
  return value.trim().toLowerCase().replaceAll(/\s+/g, ' ');
}

function matches(entry: Entry, query: string) {
  return (
    !query ||
    normalize(entry.lineName ?? '').includes(query) ||
    normalize(lineNotation(entry).notation).includes(query)
  );
}

const PAGE_SIZE = 4;

export function useLibrary(puzzle: {
  book: StudyBook;
  deck: readonly PracticeLine[];
}) {
  const [expanded, setExpanded] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [progress, setProgress] = createSignal<Progress>('all');
  const [side, setSide] = createSignal<TrainingSide>('white');
  const [count, setCount] = createSignal(PAGE_SIZE);
  const saved = createMemo(() =>
    puzzle.book
      .entries()
      .filter(
        (entry) =>
          entry.result === 'branch' ||
          !puzzle.deck.some((line) => sameLine(line, entry))
      )
  );
  const filtering = () =>
    expanded() &&
    saved().length > 0 &&
    (!!query().trim() || progress() !== 'all');
  const found = createMemo(() => {
    const term = normalize(query());
    return saved().filter((entry) => matches(entry, term));
  });
  const results = useTrainingFilter(found, progress, side);
  const reset = () => {
    setQuery('');
    setProgress('all');
    setSide('white');
    setCount(PAGE_SIZE);
  };
  return {
    saved,
    expanded,
    filtering,
    query,
    progress,
    side,
    results,
    reset,
    count,
    toggle: () => setExpanded((value) => !value),
    more: () => setCount((value) => value + PAGE_SIZE),
    search: (value: string) => {
      setQuery(value);
      setCount(PAGE_SIZE);
    },
    select: (value: Progress) => {
      setProgress(value);
      setCount(PAGE_SIZE);
    },
    changeSide: (value: TrainingSide) => {
      setSide(value);
      setCount(PAGE_SIZE);
    },
  };
}

export type LibraryState = ReturnType<typeof useLibrary>;
