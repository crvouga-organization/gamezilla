import type { Run } from '@libs/chess-puzzle-shared-ts/study-run';
import { t } from '@lingui/core/macro';
import { board960, line960 } from '@pkgs/chess-rules-shared-ts/chess960';
import {
  isDrawnPosition,
  positionStatus,
} from '@pkgs/chess-rules-shared-ts/moves';
import { type Variant, variantLine } from '@pkgs/chess-rules-shared-ts/variant';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { continuations, MAX_PLIES, type StudyBook } from './study-book';
import { play, type StudyMove, squares, trace } from './study-lines';

export type Session = {
  readonly run?: Run;
  readonly variant?: Variant | undefined;
  readonly line: PracticeLine;
  readonly practice: boolean;
  readonly resume?: boolean;
};

function situation(fen: string) {
  const check = positionStatus(fen);
  if (check?.isCheckmate) return t`Checkmate`;
  if (check?.isStalemate) return t`Stalemate`;
  if (isDrawnPosition(fen)) return t`Draw`;
  if (check?.isCheck)
    return fen.split(' ')[1] === 'w' ? t`White in check` : t`Black in check`;
  return '';
}

function initialMoves(session: Session) {
  const { line } = session;
  if (!session.resume) return [];
  if (session.variant === 'Chess960')
    return line960(line.position, line.actions)?.moves ?? [];
  return trace(line.position, line.actions);
}

function useLineState(session: Session, book: StudyBook) {
  const { line } = session;
  const [moves, setMoves] = createSignal<readonly StudyMove[]>(
    initialMoves(session)
  );
  const [revision, setRevision] = createSignal(0);
  const flipped = () => line.position.split(' ')[1] === 'b';
  const initial =
    session.variant === 'Chess960' ? board960(line.position) : line.position;
  const fen = () => moves().at(-1)?.fen ?? initial;
  const path = () => ({
    position: line.position,
    actions: moves().map((m) => m.uci),
  });
  const choices = createMemo(() =>
    session.practice || session.variant
      ? []
      : continuations(book.entries(), path(), fen())
  );
  const replace = (next: readonly StudyMove[]) => {
    setMoves(next);
    setRevision((n) => n + 1);
  };
  const append = (move: StudyMove) => {
    const next = [...moves(), move];
    setMoves(next);
    if (!session.practice && !session.variant)
      book.save({
        position: line.position,
        actions: next.map((m) => m.uci),
        result: 'branch',
      });
  };
  return {
    line,
    moves,
    revision,
    fen,
    path,
    choices,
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
  const answer = () => state.line.actions[state.moves().length];
  const record = (solved: boolean) =>
    book.recordAttempt({ ...state.line, result: solved ? 'solved' : 'retry' });
  const finish = () => {
    setDone(true);
    setFeedback(
      assisted()
        ? t`Line complete. Try it again without help.`
        : t`Solved without help.`
    );
    cues.play('puzzle-solved');
    if (!assisted()) record(true);
  };
  const assist = () => {
    if (!assisted()) record(false);
    setAssisted(true);
  };
  const reset = () => {
    state.replace([]);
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
function attemptPractice(args: {
  readonly state: LineState;
  readonly feedback: ReturnType<typeof useFeedback>;
  readonly reply: ReturnType<typeof useReply>;
  readonly cues: ReturnType<typeof useGameCuePort>;
  readonly move: StudyMove;
}) {
  const { state, feedback, reply, cues, move } = args;
  const index = state.moves().length;
  const actions = state.line.actions;
  if (move.uci !== actions[index] && !move.mate) {
    state.replace(state.moves());
    feedback.assist();
    feedback.setFeedback(t`${move.san} is legal. Try another move.`);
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

function useDrill(state: LineState, book: StudyBook, practice: boolean) {
  const cues = useGameCuePort();
  const reply = useReply(state);
  const feedback = useFeedback(state, book);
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
    feedback: feedback.feedback,
    waiting: reply.waiting,
    interactive,
    reset: () => {
      reply.cancel();
      feedback.reset();
    },
    arrow: feedback.arrow,
    reveal: feedback.reveal,
  };
}
export function useStudySession(session: Session, book: StudyBook) {
  const state = useLineState(session, book);
  const drill = useDrill(state, book, session.practice);
  const variant = session.variant;
  const outcome = createMemo(() =>
    variant
      ? variantLine(session.line.position, state.path().actions, variant)
      : null
  );
  const interactive = () => drill.interactive() && !outcome()?.result;
  const attempt = (action: string) => {
    if (!interactive()) return;
    if (variant !== 'Chess960') return drill.attempt(action);
    const next = line960(session.line.position, [
      ...state.path().actions,
      action,
    ]);
    if (next) state.replace(next.moves);
  };
  return {
    ...state,
    variant,
    outcome,
    status: createMemo(() =>
      variant ? variantStatus(outcome()?.result) : situation(state.fen())
    ),
    ...drill,
    interactive,
    attempt,
    practice: session.practice,
    browse: (direction: 'back' | 'start' | 'forward' | 'end') => {
      if (direction === 'start' || (direction === 'back' && session.practice)) {
        drill.reset();
        return;
      }
      if (session.practice) return;
      if (direction === 'back') {
        state.replace(state.moves().slice(0, -1));
        return;
      }
      const next = state.choices()[0];
      if (next) attempt(next.uci);
    },
  };
}

export type StudyState = ReturnType<typeof useStudySession>;

function variantStatus(result: 'w' | 'b' | 'draw' | null | undefined) {
  if (result === 'w') return t`White wins`;
  if (result === 'b') return t`Black wins`;
  return result === 'draw' ? t`Draw` : '';
}
