import {
  CONNECT_FOUR_ID,
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  encodeConnectFour,
  newConnectFour,
  replayConnectFour,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { chooseConnectFourColumn } from '@libs/connect-four-shared-ts/connect-four-bot';
import { connectFourCues } from '@libs/connect-four-shared-ts/connect-four-cues';
import { practiceStart } from '@libs/connect-four-shared-ts/connect-four-practice';
import { parseConnectFourColumn } from '@libs/connect-four-shared-ts/connect-four-rules';
import { t } from '@lingui/core/macro';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { ConnectFourBoard } from './connect-four-board';

function builtInExercises(): readonly PracticeLine[] {
  return [
    {
      position: 'c4:1:43355632',
      actions: ['4'],
      title: t`Both ends open`,
      explanation: t`Column 5 creates three in a row with both ends open.`,
    },
    {
      position: 'c4:1:634521130116035624',
      actions: ['3'],
      title: t`Block and attack`,
      explanation: t`Column 4 blocks the threat and opens two winning lines.`,
    },
    {
      position: 'c4:1:02206145153155231465',
      actions: ['4'],
      title: t`A ladder of threats`,
      explanation: t`Column 5 sets up stacked winning squares.`,
    },
  ];
}

function isPlayableExercise(line: PracticeLine): boolean {
  try {
    const game = decodeConnectFour(line.position);
    return (
      game.result === 0 &&
      line.actions.every((action) => parseConnectFourColumn(action) !== null)
    );
  } catch {
    return false;
  }
}

function validExercises(
  exercises: readonly PracticeLine[] | undefined
): readonly PracticeLine[] {
  return (exercises ?? []).filter(isPlayableExercise);
}

function onExerciseLine(
  current: ConnectFour,
  origin: ConnectFour,
  exercise: PracticeLine
): boolean {
  const step = current.moves.length - origin.moves.length;
  if (step < 0 || step >= exercise.actions.length) return false;
  return exercise.actions
    .slice(0, step)
    .every(
      (action, index) =>
        String(current.moves[origin.moves.length + index]) === action
    );
}

function useBotReply(
  pending: () => ConnectFour | null,
  place: (before: ConnectFour, column: number) => void
) {
  const timers = useTimers();
  createEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const column = chooseConnectFourColumn(current, 'medium', () => 0);
      if (column !== null) place(current, column);
    }, 420);
    return () => timers.clearTimeout(timer);
  });
}

function playMoveCues(args: {
  readonly port: ReturnType<typeof useGameCuePort>;
  readonly before: ConnectFour;
  readonly next: ConnectFour;
  readonly column: number;
  readonly viewerTurn: 1 | 2;
}): void {
  const { port, before, next, column, viewerTurn } = args;
  for (const cue of connectFourCues({
    before: encodeConnectFour(before),
    after: encodeConnectFour(next),
    action: String(column),
    mover: before.turn === viewerTurn ? 'viewer' : 'opponent',
  }))
    port.play(cue);
  if (next.result === 0) return;
  port.play(
    next.result === 3 ? 'draw' : next.result === viewerTurn ? 'win' : 'lose'
  );
}

function nextHintColumn(
  current: ConnectFour,
  origin: ConnectFour,
  exercise: PracticeLine | null
): number | null {
  if (exercise !== null && onExerciseLine(current, origin, exercise)) {
    const step = current.moves.length - origin.moves.length;
    const planned = parseConnectFourColumn(exercise.actions[step] ?? '');
    if (planned !== null) return planned;
  }
  return chooseConnectFourColumn(current, 'medium', () => 0);
}

function matchesExerciseStep(
  before: ConnectFour,
  origin: ConnectFour,
  exercise: PracticeLine | null,
  column: number
): boolean {
  if (exercise === null || !onExerciseLine(before, origin, exercise))
    return false;
  const step = before.moves.length - origin.moves.length;
  return (
    String(column) === exercise.actions[step] &&
    step + 1 >= exercise.actions.length
  );
}

function undoSliceLength(game: ConnectFour, origin: ConnectFour): number {
  const stepBack = game.turn === origin.turn ? 2 : 1;
  return Math.max(origin.moves.length, game.moves.length - stepBack);
}

function usePracticeState(position: () => string) {
  const start = createMemo(() => practiceStart(decodeConnectFour(position())));
  const [game, setGame] = createSignal<ConnectFour>(() => start());
  const [hint, setHint] = createSignal<number | null>(null);
  const [solved, setSolved] = createSignal(false);
  createEffect(start, (initial) => {
    setGame(initial);
    setHint(null);
    setSolved(false);
  });
  const pending = () => game().result === 0 && game().turn !== start().turn;
  const canPlay = () => game().result === 0 && !pending();
  return {
    start,
    game,
    setGame,
    hint,
    setHint,
    solved,
    setSolved,
    pending,
    canPlay,
    changed: () => game().moves.length > start().moves.length,
  };
}

function usePractice(
  position: () => string,
  exercise: () => PracticeLine | null,
  deck: {
    readonly index: () => number;
    readonly count: () => number;
    readonly next: () => void;
  }
) {
  const port = useGameCuePort();
  const state = usePracticeState(position);
  const place = (before: ConnectFour, column: number) => {
    if (before !== state.game()) return;
    const next = dropDisc(before, column);
    if (!next) return;
    if (matchesExerciseStep(before, state.start(), exercise(), column))
      state.setSolved(true);
    state.setHint(null);
    state.setGame(next);
    playMoveCues({
      port,
      before,
      next,
      column,
      viewerTurn: state.start().turn,
    });
  };
  useBotReply(() => (state.pending() ? state.game() : null), place);
  const reset = (undo: boolean) => {
    state.setHint(null);
    state.setSolved(false);
    const length = undoSliceLength(state.game(), state.start());
    const replayed = replayConnectFour(state.game().moves.slice(0, length));
    state.setGame(undo ? replayed : state.start());
  };
  const suggest = () => {
    if (!state.canPlay()) return;
    state.setHint(nextHintColumn(state.game(), state.start(), exercise()));
    port.play('puzzle-hint');
  };
  return {
    ...state,
    exercise,
    exerciseIndex: deck.index,
    exerciseCount: deck.count,
    nextExercise: deck.next,
    suggest,
    reset,
    drop: (column: number) => {
      if (state.canPlay()) place(state.game(), column);
    },
  };
}

function hintMessage(game: ConnectFour, hint: number): string {
  if (winningDrops(game).includes(hint))
    return t`Connect four in column ${hint + 1}.`;
  if (winningDrops(game, game.turn === 1 ? 2 : 1).includes(hint))
    return t`Block the threat in column ${hint + 1}.`;
  return t`Try column ${hint + 1}.`;
}

function activeStatus(model: ReturnType<typeof usePractice>): string {
  const game = model.game();
  const hint = model.hint();
  if (model.canPlay() && hint !== null) return hintMessage(game, hint);
  const exercise = model.exercise();
  if (model.solved() && exercise !== null && exercise.explanation !== '')
    return exercise.explanation;
  if (!model.canPlay()) return t`Bot is thinking…`;
  return game.turn === 1
    ? t`Your turn · Red circle`
    : t`Your turn · Yellow diamond`;
}

function status(model: ReturnType<typeof usePractice>): string {
  const game = model.game();
  if (game.result === 3) return t`Draw. The rack is full.`;
  if (game.result !== 0)
    return game.result === model.start().turn
      ? t`You won this line!`
      : t`The bot won. Undo to try a different defense.`;
  return activeStatus(model);
}

export function ConnectFourRematch(props: GameStudyProps): JSX.Element {
  const provided = createMemo(() => validExercises(props.exercises));
  const deck = createMemo(() => {
    const custom = provided();
    if (custom.length > 0) return custom;
    return props.position === undefined ? builtInExercises() : [];
  });
  const [index, setIndex] = createSignal(0);
  createEffect(deck, () => {
    setIndex(0);
  });
  const activeExercise = createMemo(() => deck()[index()] ?? null);
  const position = () =>
    activeExercise()?.position ??
    props.position ??
    encodeConnectFour(newConnectFour());
  const model = usePractice(position, activeExercise, {
    index,
    count: () => deck().length,
    next: () =>
      setIndex((i) => (deck().length > 0 ? (i + 1) % deck().length : 0)),
  });

  const startMove = () => model.start().moves.length + 1;
  return (
    <GameActivity
      activity="practice"
      startMove={startMove()}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={<PracticeStatus model={model} />}
        commands={<PracticeActions model={model} />}
      >
        <Playfield source="practice">
          <ConnectFourBoard
            position={encodeConnectFour(model.game())}
            interactive={model.canPlay()}
            testId="rematch-board"
            onDrop={model.drop}
            suggested={model.hint()?.toString()}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

function PracticeActions(props: { model: ReturnType<typeof usePractice> }) {
  const operations = () => [
    {
      id: 'hint',
      intent: 'suggest-move' as const,
      label: t`Hint`,
      testId: 'rematch-hint',
      run: props.model.suggest,
      enabled: props.model.canPlay(),
    },
    {
      id: 'undo',
      intent: 'undo' as const,
      label: t`Undo`,
      testId: 'rematch-undo',
      run: () => props.model.reset(true),
      enabled: props.model.changed(),
    },
    {
      id: 'restart',
      intent: 'restart' as const,
      label: t`Restart`,
      testId: 'rematch-restart',
      run: () => props.model.reset(false),
      enabled: props.model.changed(),
    },
    ...(props.model.exerciseCount() > 1
      ? [
          {
            id: 'next',
            intent: 'take-control' as const,
            label: t`Next exercise`,
            testId: 'rematch-next',
            run: props.model.nextExercise,
            enabled: true,
          },
        ]
      : []),
  ];
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={operations()}
    />
  );
}

function exerciseHeading(
  exercise: PracticeLine,
  index: number,
  count: number
): string {
  const position = index + 1;
  return count > 1
    ? `${exercise.title} · ${position} of ${count}`
    : exercise.title;
}

function PracticeStatus(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <Section purpose="turn">
      <Side
        player={{
          gameId: CONNECT_FOUR_ID,
          side: props.model.start().turn === 1 ? 'white' : 'black',
        }}
      />
      <Show when={props.model.exercise()} keyed>
        {(exercise) => (
          <Narrative purpose="metadata">
            {exerciseHeading(
              exercise,
              props.model.exerciseIndex(),
              props.model.exerciseCount()
            )}
          </Narrative>
        )}
      </Show>
      <Narrative purpose="instruction">{status(props.model)}</Narrative>
    </Section>
  );
}
