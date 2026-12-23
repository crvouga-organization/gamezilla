import {
  MAX_PLIES,
  type StudyBook,
  type TrainingSide,
} from '@libs/chess-study-client-ts/study-book';
import {
  type ComputerGame,
  useStudyComputer,
} from '@libs/chess-study-client-ts/study-computer';
import {
  branchNotes,
  EMPTY_NOTE,
  MARK_LIMIT,
} from '@libs/chess-study-client-ts/study-notes';
import {
  type StudyState,
  squares,
} from '@libs/chess-study-client-ts/study-session';
import { t } from '@lingui/core/macro';
import {
  ChessPosition,
  type StudyMark,
} from '@pkgs/chess-board-root-client-ts/position';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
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
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import { moveLabel, StudySaveWarning } from './study-annotation';
import { RehearsalProgress } from './study-lines';
import { CastleControls, VariantStatus } from './study-tools';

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

export function StudyBoard(props: {
  state: StudyState;
  locked?: () => boolean;
}): JSX.Element {
  const look = useChessBoardLook();
  const mark = (shape: StudyMark) => markGesture(props.state, shape);
  const markings = createMemo(() => studyMarkings(props.state));
  const candidates = createMemo(() => {
    const arrow = props.state.arrow();
    return arrow
      ? [arrow]
      : props.state.choices().flatMap((move) => squares(move.uci) ?? []);
  });
  return (
    <ChessPosition
      activity={props.state.practice ? 'practice' : 'study'}
      preferences={look}
      variantStudy={!!props.state.variant}
      fen={props.state.fen()}
      fenSyncKey={props.state.revision()}
      orientation={props.state.flipped() ? 'black' : 'white'}
      interactive={!props.locked?.() && props.state.interactive()}
      onBrowse={
        props.locked ||
        props.state.waiting() ||
        (props.state.rehearsal && props.state.done())
          ? undefined
          : props.state.browse
      }
      candidates={candidates()}
      markings={markings()}
      onMark={savedNote(props.state) ? mark : undefined}
      lastMove={squares(props.state.moves().at(-1)?.uci ?? '')}
      onMove={(move) => {
        if (!props.locked?.()) props.state.attempt(formatUci(move));
      }}
      testId={'chess-study-board'}
    />
  );
}

export function StudyStatus(props: {
  state: StudyState;
  book: StudyBook;
  leave: (() => void) | undefined;
}): JSX.Element {
  const turn = () =>
    props.state.fen().split(' ')[1] === 'w'
      ? t`White to move`
      : t`Black to move`;
  const message = () => {
    if (props.state.feedback()) return props.state.feedback();
    if (props.state.waiting()) return t`Opponent replying…`;
    if (props.state.moves().length === MAX_PLIES)
      return t`Line limit reached. Step back to branch.`;
    if (props.state.status()) return props.state.status();
    return turn();
  };
  return (
    <Section purpose="announcement">
      <StudySaveWarning book={props.book} leave={props.leave} />
      <Narrative purpose="instruction">{message()}</Narrative>
      <VariantStatus outcome={props.state.outcome} />
      <Show
        when={props.state.rehearsal}
        keyed
        fallback={
          <>
            <Narrative purpose="metadata">
              {props.state.practice
                ? props.state.done()
                  ? props.state.line.explanation
                  : t`Find the continuation. Swipe right from empty space to retry.`
                : t`Tap the last move’s empty origin to undo. Swipe right to rewind or left to follow a line.`}
            </Narrative>
            <Narrative purpose="metadata">
              {props.state.done()
                ? t`Tap the left half to retry.`
                : studyHelp(props.state)}
            </Narrative>
          </>
        }
      >
        {(run) => <RehearsalProgress run={run} state={props.state} />}
      </Show>
    </Section>
  );
}

type Game = ReturnType<typeof useStudyComputer>;

function label(level: BotDifficulty) {
  if (level === 'hard') return t`Hard`;
  return level === 'medium' ? t`Medium` : t`Easy`;
}

function canPlay(state: StudyState) {
  if (!state.interactive()) return false;
  if (state.variant) return true;
  const status = state.boardStatus();
  return status && !status.isCheckmate && !status.isDraw;
}

function computerGame(
  state: StudyState,
  side: TrainingSide,
  level: BotDifficulty
): ComputerGame {
  return {
    position: state.line.position,
    history: state.moves(),
    variant: state.variant,
    side,
    level,
  };
}

export function ComputerStart(props: {
  state: StudyState;
  start: (config: ComputerGame) => void;
}) {
  const [open, toggle] = createSignal(false);
  const [level, choose] = createSignal<BotDifficulty>('medium');
  const available = createMemo(() => canPlay(props.state));
  const start = (side: TrainingSide) => {
    toggle(false);
    props.start(computerGame(props.state, side, level()));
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
    case 'w':
      return t`White wins`;
    case 'b':
      return t`Black wins`;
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
  return turnMessage(game);
}

function turnMessage(game: Game) {
  if (game.failed())
    return t`The computer couldn’t reply. Try again or go back to your study.`;
  if (game.waiting()) return t`Opponent replying…`;
  return game.boardStatus()?.isCheck
    ? t`You’re in check. Your move.`
    : t`Your move`;
}

type Controls = { back: () => void; analyze: (actions: string[]) => void };

function Commands(props: Controls & { game: Game }) {
  return (
    <>
      <CastleControls
        state={{
          outcome: props.game.variantState,
          attempt: props.game.attempt,
          interactive: props.game.interactive,
        }}
      />
      <Show when={props.game.failed()}>
        <Action label={t`Retry reply`} run={props.game.retry} />
      </Show>
      <Action
        label={t`Take back`}
        disabled={!props.game.canUndo()}
        run={props.game.undo}
      />
      <Show when={props.game.moves().length > props.game.historyLength}>
        <Action
          scope="item"
          label={t`Analyze game`}
          run={() => props.analyze(props.game.moves().map((m) => m.uci))}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Restart game`}
          run={props.game.reset}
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
      <VariantStatus outcome={props.game.variantState} practice />
      <Show when={props.game.repertoire}>
        <Action
          scope="item"
          purpose="alternative"
          disabled={props.game.waiting()}
          label={
            props.game.counter()
              ? t`Switch to Classical`
              : t`Switch to Counterplay`
          }
          run={props.game.switchStyle}
        />
        <Narrative purpose="metadata">
          {props.game.counter()
            ? t`Counterplay · Sicilian against e4, Nf6 against d4`
            : t`Classical · e5 against e4, d5 against d4`}
        </Narrative>
      </Show>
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
  const game = useStudyComputer(
    untrack(() => props.config),
    useRandom()
  );
  const look = useChessBoardLook();
  const notation = createMemo(() =>
    game.moves().map((m, i) => moveLabel(props.config.position, i, m.san))
  );
  return (
    <GameActivity
      activity="study"
      name={t`Computer practice · ${label(props.config.level)}`}
      finish={props.back}
    >
      <GuidedPlay
        task="study"
        objective={
          <ComputerStatus
            side={props.config.side}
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
          activity={props.config.variant ? 'study' : 'practice'}
          variantStudy={!!props.config.variant}
          candidates={[]}
          preferences={look}
          fen={game.fen()}
          fenSyncKey={game.revision()}
          orientation={props.config.side}
          interactive={game.interactive()}
          lastMove={squares(game.moves().at(-1)?.uci ?? '')}
          onMove={(move) => game.attempt(formatUci(move))}
          testId="chess-study-board"
        />
      </GuidedPlay>
    </GameActivity>
  );
}
