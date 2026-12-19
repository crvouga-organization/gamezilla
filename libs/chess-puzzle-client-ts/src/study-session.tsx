import type { Run } from '@libs/chess-puzzle-shared-ts/study-run';
import { t } from '@lingui/core/macro';
import { studyVariations } from '@pkgs/chess-companion-shared-ts/chess-reader';
import { repertoireMove } from '@pkgs/chess-companion-shared-ts/openings';
import { board960, line960 } from '@pkgs/chess-rules-shared-ts/chess960';
import {
  isDrawnPosition,
  legalMoves,
  positionStatus,
} from '@pkgs/chess-rules-shared-ts/moves';
import { type Variant, variantLine } from '@pkgs/chess-rules-shared-ts/variant';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import { continuations, MAX_PLIES, type StudyBook } from './study-book';
import { play, START, type StudyMove, squares, trace } from './study-lines';

export type Session = {
  readonly run?: Run;
  readonly bot?: boolean | undefined;
  readonly variant?: Variant | undefined;
  readonly line: PracticeLine;
  readonly practice: boolean;
  readonly resume?: boolean;
};

export function analysis(
  position: string,
  actions: readonly string[] = []
): Session {
  return {
    practice: false,
    resume: true,
    line: { position, actions, title: t`Analysis board`, explanation: '' },
  };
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
    session.practice || session.variant || session.bot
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
    if (!interactive()) return false;
    const move = play(state.fen(), action);
    if (!move) return false;
    if (!practice) state.append(move);
    else attemptPractice({ state, feedback, reply, cues, move });
    return true;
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
type Outcome = ReturnType<typeof variantLine>;
function chooseReply(fen: string, outcome: Outcome, bookMove?: string) {
  const moves = legalMoves(fen);
  const mate = moves.find((move) => move.san.endsWith('#'));
  const known = mate ?? moves.find((move) => move.san === bookMove);
  if (known) return known.uci;
  if (outcome?.variant === 'Three-check') {
    const check = moves.find((move) => move.san.endsWith('+'));
    if (check) return check.uci;
  }
  if (outcome?.variant === 'King of the Hill') {
    const kings = moves
      .filter((move) => move.san.startsWith('K'))
      .sort((a, b) => distance(a.to) - distance(b.to));
    if (kings[0] && distance(kings[0].to) < distance(kings[0].from))
      return kings[0].uci;
  }
  if (outcome?.variant === 'Chess960' && outcome.castles[0])
    return outcome.castles[0].uci;
  return engineReply(fen, moves);
}

function engineReply(fen: string, moves: ReturnType<typeof legalMoves>) {
  const first = studyVariations(fen)[0]?.actions[0];
  return moves.find((move) => move.uci === first)?.uci ?? moves[0]?.uci;
}

function distance(square: string) {
  return (
    Math.abs(square.charCodeAt(0) - 100.5) + Math.abs(Number(square[1]) - 4.5)
  );
}

function repeated(state: LineState) {
  const key = state.fen().split(' ', 4).join(' ');
  const positions = [
    state.line.position,
    ...state.moves().map((move) => move.fen),
  ];
  return (
    positions.filter((fen) => fen.split(' ', 4).join(' ') === key).length >= 3
  );
}

function useRepertoire(state: LineState, outcome: () => Outcome) {
  const [counter, setCounter] = createSignal(false);
  const repertoire = () => state.line.position === START && !outcome();
  const next = () =>
    repertoire()
      ? repertoireMove(
          state.moves().map((move) => move.san),
          counter() ? 'counterplay' : 'classical'
        )
      : undefined;
  return {
    repertoire,
    counter,
    next,
    switchStyle: () => setCounter((old) => !old),
  };
}

function useSparring(
  state: LineState,
  outcome: () => Outcome,
  playMove: (action: string) => boolean
) {
  const timers = useTimers();
  const [waiting, setWaiting] = createSignal(false);
  const initial = untrack(state.moves);
  const style = useRepertoire(state, outcome);
  const [turns, setTurns] = createSignal<readonly number[]>([]);
  let handle: unknown;
  function cancel() {
    if (handle !== undefined) timers.clearTimeout(handle);
    handle = undefined;
    setWaiting(false);
  }
  onCleanup(cancel);
  function reply() {
    cancel();
    if (finished()) return;
    const move = chooseReply(state.fen(), outcome(), style.next());
    if (move) playMove(move);
  }
  function play(action: string) {
    const before = state.moves().length;
    if (!playMove(action)) return;
    setTurns((old) => [...old, before]);
    setWaiting(true);
    handle = timers.setTimeout(reply, 480);
  }
  function undo(all: boolean) {
    cancel();
    const previous = turns().at(-1);
    if (previous === undefined) return;
    state.replace(all ? initial : state.moves().slice(0, previous));
    setTurns((old) => (all ? [] : old.slice(0, -1)));
  }
  function finished() {
    if (state.moves().length >= MAX_PLIES) return true;
    const line = outcome();
    if (line) return !!line.result;
    return (
      repeated(state) ||
      isDrawnPosition(state.fen()) ||
      positionStatus(state.fen())?.isCheckmate === true
    );
  }
  return {
    waiting: () => waiting() && !finished(),
    finished,
    play,
    undo,
    canUndo: () => turns().length > 0,
    ...style,
  };
}

function studyPlayer(
  session: Session,
  state: LineState,
  drill: ReturnType<typeof useDrill>
) {
  return (action: string) => {
    if (session.variant !== 'Chess960') return drill.attempt(action);
    const next = line960(session.line.position, [
      ...state.path().actions,
      action,
    ]);
    if (next) state.replace(next.moves);
    return !!next;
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
  const playMove = studyPlayer(session, state, drill);
  const bot = session.bot ? useSparring(state, outcome, playMove) : null;
  const interactive = () =>
    drill.interactive() &&
    !outcome()?.result &&
    !bot?.waiting() &&
    !bot?.finished();
  const attempt = (action: string) => {
    if (!interactive()) return;
    if (bot) bot.play(action);
    else playMove(action);
  };
  return {
    ...state,
    variant,
    outcome,
    status: createMemo(() =>
      variant
        ? variantStatus(outcome()?.result)
        : bot && repeated(state)
          ? t`Draw by repetition`
          : situation(state.fen())
    ),
    ...drill,
    bot,
    waiting: bot?.waiting ?? drill.waiting,
    interactive,
    attempt,
    practice: session.practice,
    browse: (direction: 'back' | 'start' | 'forward' | 'end') => {
      if (bot) {
        if (direction === 'start' || direction === 'back')
          bot.undo(direction === 'start');
        return;
      }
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
