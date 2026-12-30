import { t } from '@lingui/core/macro';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useRandom } from '@platform/uuid-client/solid';
import {
  ChessPosition,
  type StudyMark,
} from '@product/chess-board-client/position';
import { sideToMoveOf } from '@product/chess-rules-shared/fen';
import { isSquare } from '@product/chess-rules-shared/squares';
import { formatUci } from '@product/chess-rules-shared/uci';
import {
  MAX_PLIES,
  type StudyBook,
  type TrainingSide,
} from '@product/chess-study-client/study-book';
import {
  type ComputerGame,
  useStudyComputer,
} from '@product/chess-study-client/study-computer';
import {
  branchNotes,
  EMPTY_NOTE,
  MARK_LIMIT,
} from '@product/chess-study-client/study-notes';
import {
  type StudyState,
  squares,
} from '@product/chess-study-client/study-session';
import {
  GameActivity,
  GuidedPlay,
} from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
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
      variantStudy={!!s.variant}
      fen={s.fen()}
      fenSyncKey={s.revision()}
      orientation={s.flipped() ? 'black' : 'white'}
      interactive={!props.locked?.() && s.interactive()}
      onBrowse={
        props.locked || s.waiting() || (s.rehearsal && s.done())
          ? undefined
          : s.browse
      }
      candidates={candidates()}
      markings={markings()}
      onMark={savedNote(s) ? mark : undefined}
      lastMove={squares(s.moves().at(-1)?.uci ?? '')}
      onMove={(move) => {
        if (!props.locked?.()) s.attempt(formatUci(move));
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
  const s = props.state;
  const turn = () =>
    sideToMoveOf(s.fen()) === 'w' ? t`White to move` : t`Black to move`;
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
      <VariantStatus outcome={s.outcome} />
      <Show
        when={s.rehearsal}
        keyed
        fallback={
          <>
            <Show when={s.practice && s.done()}>
              <Narrative purpose="metadata">{s.line.explanation}</Narrative>
            </Show>
            <Details purpose="help" title={t`Study controls`}>
              <Show when={!s.done()}>
                <Narrative purpose="body">
                  {s.practice
                    ? t`Find the continuation. Swipe right from empty space to retry.`
                    : t`Tap the last move’s empty origin to undo. Swipe right to rewind or left to follow a line.`}
                </Narrative>
              </Show>
              <Narrative purpose="body">
                {s.done() ? t`Tap the left half to retry.` : studyHelp(s)}
              </Narrative>
            </Details>
          </>
        }
      >
        {(run) => <RehearsalProgress run={run} state={s} />}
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
        purpose="alternative"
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
              purpose="alternative"
              scope="item"
              label={t`Play as White`}
              run={() => start('white')}
            />
            <Action
              purpose="alternative"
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
  const g = props.game;
  return (
    <>
      <CastleControls
        state={{
          outcome: g.variantState,
          attempt: g.attempt,
          interactive: g.interactive,
        }}
      />
      <Show when={g.failed()}>
        <Action purpose="primary" label={t`Retry reply`} run={g.retry} />
      </Show>
      <Action
        purpose="alternative"
        label={t`Take back`}
        disabled={!g.canUndo()}
        run={g.undo}
      />
      <Show when={g.moves().length > g.historyLength}>
        <Action
          purpose="alternative"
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
          activity={config.variant ? 'study' : 'practice'}
          variantStudy={!!config.variant}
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
