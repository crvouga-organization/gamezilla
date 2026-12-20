import { chooseChessBotMove } from '@libs/chess-rules-shared-ts/chess-bots';
import { t } from '@lingui/core/macro';
import {
  ChessPosition,
  type StudyMark,
} from '@pkgs/chess-board-root-client-ts/position';
import {
  isDrawnPosition,
  legalMoves,
  positionStatus,
} from '@pkgs/chess-rules-shared-ts/moves';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  GuidedPlay,
} from '@pkgs/game-ui-client-ts/game-activity';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import { moveLabel, StudySaveWarning } from './study-annotation';
import { MAX_PLIES, type StudyBook, type TrainingSide } from './study-book';
import {
  firstSide,
  play,
  RehearsalProgress,
  type StudyMove,
} from './study-lines';
import { branchNotes, EMPTY_NOTE, MARK_LIMIT } from './study-notes';
import { type StudyState, squares } from './study-session';

const markColors = new Map<string, StudyMark['color']>([
  ['G', 'green'],
  ['R', 'red'],
  ['Y', 'yellow'],
  ['B', 'blue'],
]);

function savedNote(state: StudyState) {
  const ply = state.moves().length;
  if (state.practice || !ply || !state.branch()) return;
  return state.branch()?.notes?.[ply] ?? EMPTY_NOTE;
}

function markGesture(state: StudyState, shape: StudyMark) {
  const note = savedNote(state);
  if (!note) return;
  for (const [key, color] of markColors) {
    if (color !== shape.color) continue;
    const result = branchNotes.toggleMark(
      note,
      key + shape.from + (shape.to ?? '')
    );
    if (result) state.annotate(result);
    return;
  }
}

function studyHelp(state: StudyState) {
  const note = savedNote(state);
  if (!note) return t`Swipe vertically from an empty square to flip.`;
  if (note.marks?.length === MARK_LIMIT)
    return t`All ${MARK_LIMIT} markings used. Remove one in My lines to add another.`;
  return t`Right-click or drag with the right button to save marks. On touch, use My lines.`;
}

function studyMarkings(state: StudyState) {
  const marks = savedNote(state)?.marks;
  if (!marks?.length) return;
  const shapes: StudyMark[] = [];
  for (const mark of marks) {
    const color = markColors.get(mark.charAt(0));
    const from = mark.slice(1, 3);
    const to = mark.slice(3) || null;
    if (color && isSquare(from) && (to === null || isSquare(to)))
      shapes.push({ from, to, color });
  }
  return shapes;
}

export function StudyBoard(props: { state: StudyState }): JSX.Element {
  const s = props.state;
  const look = useChessBoardLook();
  const mark = (shape: StudyMark) => markGesture(s, shape);
  const markings = createMemo(() => studyMarkings(s));
  const candidates = createMemo(() => {
    const arrow = s.arrow();
    return arrow
      ? [arrow]
      : s.choices().flatMap((move) => squares(move.uci) ?? []);
  });
  return (
    <ChessPosition
      activity={s.practice ? 'practice' : 'study'}
      preferences={look}
      fen={s.fen()}
      fenSyncKey={s.revision()}
      orientation={s.flipped() ? 'black' : 'white'}
      interactive={s.interactive()}
      onBrowse={s.waiting() || (s.rehearsal && s.done()) ? undefined : s.browse}
      candidates={candidates()}
      markings={markings()}
      onMark={savedNote(s) ? mark : undefined}
      lastMove={squares(s.moves().at(-1)?.uci ?? '')}
      onMove={(move) => s.attempt(formatUci(move))}
      testId={'chess-study-board'}
    />
  );
}

export function StudyStatus(props: {
  state: StudyState;
  book: StudyBook;
  leave: (() => void) | undefined;
}): JSX.Element {
  const s = props.state;
  const turn = () =>
    s.fen().split(' ')[1] === 'w' ? t`White to move` : t`Black to move`;
  const message = () => {
    if (s.feedback()) return s.feedback();
    if (s.waiting()) return t`Opponent replying…`;
    if (s.moves().length === MAX_PLIES)
      return t`Line limit reached. Step back to branch.`;
    if (s.status()) return s.status();
    return turn();
  };
  return (
    <Section purpose="announcement">
      <StudySaveWarning book={props.book} leave={props.leave} />
      <Narrative purpose="instruction">{message()}</Narrative>
      <Show
        when={s.rehearsal}
        keyed
        fallback={
          <>
            <Narrative purpose="metadata">
              {s.practice
                ? s.done()
                  ? s.line.explanation
                  : t`Find the continuation. Swipe right from empty space to retry.`
                : t`Tap the last move’s empty origin to undo. Swipe right to rewind or left to follow a line.`}
            </Narrative>
            <Narrative purpose="metadata">
              {s.done() ? t`Tap the left half to retry.` : studyHelp(s)}
            </Narrative>
          </>
        }
      >
        {(run) => <RehearsalProgress run={run} state={s} />}
      </Show>
    </Section>
  );
}

export type ComputerGame = {
  position: string;
  side: TrainingSide;
  level: BotDifficulty;
};

type Outcome = TrainingSide | 'stalemate' | 'repetition' | 'draw' | 'limit';

function repetitionKey(fen: string) {
  return fen.split(' ', 4).join(' ');
}

function startingKey(fen: string) {
  const key = repetitionKey(fen);
  if (key.endsWith(' -') || legalMoves(fen).some((m) => m.isEnPassant))
    return key;
  return key.replace(/ [a-h][36]$/, ' -');
}

function result(
  root: string,
  moves: readonly StudyMove[],
  fen: string
): Outcome | null {
  const status = positionStatus(fen);
  if (status?.isCheckmate)
    return firstSide(fen) === 'white' ? 'black' : 'white';
  if (status?.isStalemate) return 'stalemate';
  if (isDrawnPosition(fen)) return 'draw';
  const key = repetitionKey(fen);
  let count = Number(root === key);
  for (const move of moves)
    if (repetitionKey(move.fen) === key && ++count === 3) return 'repetition';
  return moves.length >= MAX_PLIES ? 'limit' : null;
}

function reply(fen: string, level: BotDifficulty, random: () => number) {
  try {
    const action = chooseChessBotMove(fen, level, random);
    return action ? play(fen, action) : null;
  } catch {
    return null;
  }
}

export function useStudyComputer(config: ComputerGame, random: () => number) {
  const timers = useTimers();
  const { position, side, level } = config;
  const root = startingKey(position);
  const [moves, setMoves] = createSignal<readonly StudyMove[]>([]);
  const [revision, bump] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const fen = () => moves().at(-1)?.fen ?? position;
  const outcome = createMemo(() => result(root, moves(), fen()));
  const playerTurn = () => firstSide(fen()) === side;
  const waiting = () => !outcome() && !playerTurn() && !failed();
  const interactive = () => !outcome() && playerTurn();
  const attempt = (uci: string) => {
    if (!interactive()) return;
    const move = play(fen(), uci);
    if (move) setMoves([...moves(), move]);
  };
  createEffect(
    () => (waiting() ? moves() : null),
    (line) => {
      if (!line) return;
      const timer = timers.setTimeout(() => {
        if (moves() !== line || !waiting()) return;
        const move = reply(fen(), level, random);
        if (move) setMoves([...line, move]);
        else setFailed(true);
      }, 340);
      return () => timers.clearTimeout(timer);
    }
  );
  const rewind = (length: number) => {
    setFailed(false);
    setMoves(moves().slice(0, length));
    bump((n) => n + 1);
  };
  const decision = () => moves().length - (playerTurn() ? 2 : 1);
  const canUndo = () => decision() >= 0;
  const undo = () => {
    if (canUndo()) rewind(decision());
  };
  return {
    fen,
    moves,
    revision,
    outcome,
    waiting,
    failed,
    interactive,
    attempt,
    canUndo,
    undo,
    reset: () => rewind(0),
    retry: () => setFailed(false),
  };
}

type Game = ReturnType<typeof useStudyComputer>;

function label(level: BotDifficulty) {
  if (level === 'hard') return t`Hard`;
  return level === 'medium' ? t`Medium` : t`Easy`;
}

export function ComputerStart(props: {
  position: string;
  start: (config: ComputerGame) => void;
}) {
  const [open, toggle] = createSignal(false);
  const [level, choose] = createSignal<BotDifficulty>('medium');
  const available = createMemo(() => {
    const status = positionStatus(props.position);
    return status && !status.isCheckmate && !isDrawnPosition(props.position);
  });
  const start = (side: TrainingSide) => {
    toggle(false);
    props.start({ position: props.position, side, level: level() });
  };
  return (
    <Show when={available()}>
      <Action
        scope="item"
        label={t`Play from here`}
        opens="dialog"
        run={() => toggle(true)}
      />
      <Show when={open()}>
        <Surface
          purpose="setup"
          title={t`Play against the computer`}
          visible
          onClose={() => toggle(false)}
          closeDataSet={{ testid: 'study-computer-cancel' }}
        >
          <Section purpose="workflow">
            <Narrative purpose="instruction">{t`Unrated game against the computer from this position. Your study stays unchanged.`}</Narrative>
            <Choice
              purpose="mode"
              accessibleName={t`Computer level`}
              value={level()}
              change={(key) =>
                choose(key === 'easy' || key === 'hard' ? key : 'medium')
              }
              options={(['easy', 'medium', 'hard'] as const).map((key) => ({
                key,
                label: label(key),
              }))}
            />
            <Action
              scope="item"
              label={t`Play as White`}
              run={() => start('white')}
            />
            <Action
              scope="item"
              label={t`Play as Black`}
              run={() => start('black')}
            />
          </Section>
        </Surface>
      </Show>
    </Show>
  );
}

function message(game: Game) {
  switch (game.outcome()) {
    case 'white':
      return t`White wins by checkmate`;
    case 'black':
      return t`Black wins by checkmate`;
    case 'stalemate':
      return t`Draw by stalemate`;
    case 'repetition':
      return t`Draw by threefold repetition`;
    case 'draw':
      return t`Draw`;
    case 'limit':
      return t`Practice limit of ${MAX_PLIES} half-moves reached. Analyze the moves or restart the game.`;
  }
  if (game.failed())
    return t`The computer couldn’t reply. Try again or go back to your study.`;
  if (game.waiting()) return t`Opponent replying…`;
  return positionStatus(game.fen())?.isCheck
    ? t`You’re in check. Your move.`
    : t`Your move`;
}

type Controls = { back: () => void; analyze: (actions: string[]) => void };

function Commands(props: Controls & { game: Game }) {
  const g = props.game;
  return (
    <>
      <Show when={g.failed()}>
        <Action label={t`Retry reply`} run={g.retry} />
      </Show>
      <Action label={t`Take back`} disabled={!g.canUndo()} run={g.undo} />
      <Show when={g.moves().length}>
        <Action
          scope="item"
          label={t`Analyze game`}
          run={() => props.analyze(g.moves().map((m) => m.uci))}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Restart game`}
          run={g.reset}
        />
      </Show>
      <Action
        scope="item"
        purpose="alternative"
        label={t`Back to study`}
        run={props.back}
      />
    </>
  );
}

function ComputerStatus(props: {
  side: TrainingSide;
  last: string | undefined;
  game: Game;
}) {
  return (
    <Section purpose="announcement">
      <Narrative purpose="metadata">
        {props.side === 'white' ? t`You play White` : t`You play Black`}
      </Narrative>
      <Narrative purpose="instruction" update="event">
        <Show when={props.last}>
          {(latest) => (
            <>
              {latest()}
              {' · '}
            </>
          )}
        </Show>
        {message(props.game)}
      </Narrative>
    </Section>
  );
}

export function ComputerPractice(props: Controls & { config: ComputerGame }) {
  const config = props.config;
  const game = useStudyComputer(config, useRandom());
  const look = useChessBoardLook();
  const notation = createMemo(() =>
    game.moves().map((m, i) => moveLabel(config.position, i, m.san))
  );
  return (
    <GameActivity
      activity="study"
      name={t`Computer practice · ${label(config.level)}`}
      finish={props.back}
    >
      <GuidedPlay
        task="study"
        objective={
          <ComputerStatus
            side={config.side}
            last={notation().at(-1)}
            game={game}
          />
        }
        commands={
          <Commands game={game} back={props.back} analyze={props.analyze} />
        }
        explanation={
          <Section purpose="workflow">
            <Narrative purpose="instruction">{t`This practice game is temporary. Analyze the moves to explore a variation or export the game.`}</Narrative>
            <Show when={notation().length}>
              <Narrative purpose="identifier">
                {notation().join('  ')}
              </Narrative>
            </Show>
          </Section>
        }
      >
        <ChessPosition
          activity="practice"
          candidates={[]}
          preferences={look}
          fen={game.fen()}
          fenSyncKey={game.revision()}
          orientation={config.side}
          interactive={game.interactive()}
          lastMove={squares(game.moves().at(-1)?.uci ?? '')}
          onMove={(move) => game.attempt(formatUci(move))}
          testId="chess-study-board"
        />
      </GuidedPlay>
    </GameActivity>
  );
}
