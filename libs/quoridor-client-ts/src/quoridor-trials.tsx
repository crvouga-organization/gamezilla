import type { LessonStep } from '@libs/how-to-play-client-ts/lesson';
import {
  decodeQuoridor,
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
  type Quoridor,
  type QuoridorMode,
  replayQuoridor,
} from '@libs/quoridor-shared-ts/quoridor';
import { chooseQuoridorAction } from '@libs/quoridor-shared-ts/quoridor-bot';
import { quoridorCues } from '@libs/quoridor-shared-ts/quoridor-cues';
import {
  QUORIDOR_IDS,
  QUORIDOR_SIDES,
} from '@libs/quoridor-shared-ts/quoridor-rules';
import {
  practiceQuoridorStart,
  type QuoridorStudySetup,
  quoridorStudySetups,
  type RouteTrial,
  raceLimit,
  trialAction,
  trialRounds,
  trialStart,
} from '@libs/quoridor-shared-ts/quoridor-training';
import { plural, t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { quoridorPlayerName } from '@pkgs/quoridor-board-client-ts/position';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';

const Board = deferredComponent(
  () => import('./quoridor-board'),
  'QuoridorBoard'
);

function detourCopy(hill: boolean) {
  return {
    title: () => t`Design a detour`,
    objective: () => t`Delay North without changing another route length.`,
    challenge: () =>
      hill
        ? t`Add four steps to North’s route with one wall. Keep the other three distances unchanged.`
        : t`Add two steps to North’s route with one wall. Keep your distance unchanged.`,
    prompt: () =>
      hill
        ? t`Use the upright wall beside d6 as one side of a corner. Block North’s straight path.`
        : t`The wall beside d6 already closes one exit. Extend the detour to the right.`,
    explanation: () =>
      t`Compare routes and select a pawn to see every shortest path. Counts ignore pawns and jumps. Slide between gaps to compare walls. Release over a square to cancel or in a gap to place.`,
    mistakePrompt: () =>
      t`Check each distance before you commit. Only North should take a longer route.`,
    success: () =>
      t`You made North walk around the corner without slowing anyone else.`,
  };
}

function raceCopy(mode: QuoridorMode, trial: RouteTrial) {
  const defense = trial === 'defense';
  const limit = raceLimit(mode, trial);
  return {
    title: () => (defense ? t`One move from defeat` : t`Beat the runners`),
    objective: () => t`Win as South in at most ${limit} turns.`,
    challenge: () =>
      defense
        ? t`A rival can win next turn. Stop them and win as South in three turns.`
        : t`Race as South. Reach the goal in ${limit} turns or fewer, before any runner.`,
    prompt: () =>
      defense
        ? mode === 'hill'
          ? t`Close the west entrance to e5. Leave the approach from e4 open.`
          : t`Turn the short wall near e2 into a corner. Then sprint up the d file.`
        : mode === 'hill'
          ? t`Get to d4 as West approaches. The wall behind e4 lets you jump diagonally onto the hill.`
          : t`Stop one square short of a face-off. Spend a turn on a wall and let North approach so you can jump.`,
    explanation: () =>
      t`Runners move after you, choosing the landing closest to their goal. They can jump. Route lengths count walking steps around walls, ignoring pawns. Undo takes back a full round.`,
    mistakePrompt: () =>
      t`That line runs out of time or lets a runner win. Try a different move or undo a round.`,
    success: () =>
      defense
        ? t`One wall bought you the time to finish first.`
        : t`You won the race within the turn limit.`,
  };
}

export function routeTrial(mode: QuoridorMode, trial: RouteTrial): LessonStep {
  const start = trialStart(mode, trial);
  const detour = trial === 'detour';
  return {
    id: 'route-' + trial,
    ...(detour ? detourCopy(mode === 'hill') : raceCopy(mode, trial)),
    initial: () => encodeQuoridor(start),
    play: (position, action) => trialAction(start, trial, position, action),
    reachedGoal: (position) => detour || decodeQuoridor(position).winner === 0,
    nextPrompt: (position) => {
      const game = decodeQuoridor(position);
      const left = raceLimit(mode, trial) - trialRounds(game, start);
      const replies = game.actions.slice(1 - game.pawns.length).join(' · ');
      if (!trialRounds(game, start))
        return t`Back at the start. Play as South.`;
      const turns = plural(left, {
        one: 'South has one turn left.',
        other: 'South has # turns left.',
      });
      return t`Runners played ${replies}. ${turns}`;
    },
    Board: (props) => (
      <Board
        position={props.position}
        orientation="white"
        interactive={!props.complete && !props.readOnly}
        syncKey={props.syncKey}
        onAction={props.onAction}
        testId="practice-board"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        sound
        training={{ start, trial }}
      />
    ),
  };
}

function setupCopy(
  mode: QuoridorMode,
  kind: QuoridorStudySetup['kind']
): Pick<PracticeLine, 'title' | 'explanation'> {
  if (kind === 'missed-wall')
    return mode === 'hill'
      ? {
          title: t`Block a hill threat`,
          explanation: t`Watch every seat in King of the Hill—d5h stops North from reaching e5 next turn.`,
        }
      : {
          title: t`Guard the finishing lane`,
          explanation: t`Horizontal wall d8h closes the last step onto e9.`,
        };
  if (kind === 'path-swing')
    return mode === 'hill'
      ? {
          title: t`Force a four-step detour`,
          explanation: t`Horizontal wall e6h sends North around while every other path stays open.`,
        }
      : {
          title: t`Create a two-step swing`,
          explanation: t`Horizontal wall e6h lengthens North’s route without slowing South.`,
        };
  return mode === 'hill'
    ? {
        title: t`Sprint to the hill`,
        explanation: t`Stepping onto e5 wins the center hill ahead of all three rivals.`,
      }
    : {
        title: t`Jump to lead the race`,
        explanation: t`Jumping over North onto e7 skips a full step and takes the lead.`,
      };
}

function builtInStudyExercises(mode: QuoridorMode): readonly PracticeLine[] {
  return quoridorStudySetups(mode).map((setup) => ({
    position: setup.position,
    actions: setup.actions,
    ...setupCopy(mode, setup.kind),
  }));
}

function isPlayableStudyExercise(line: PracticeLine): boolean {
  try {
    const game = decodeQuoridor(line.position);
    return (
      game.winner === null &&
      line.actions.every((action) => /^(?:[a-i][1-9][hv]?|pass)$/.test(action))
    );
  } catch {
    return false;
  }
}

function studyLineStep(
  current: Quoridor,
  origin: Quoridor,
  exercise: PracticeLine | null
): number | null {
  if (exercise === null) return null;
  const step = current.actions.length - origin.actions.length;
  if (step < 0 || step >= exercise.actions.length) return null;
  const matched = exercise.actions
    .slice(0, step)
    .every(
      (action, i) => current.actions[origin.actions.length + i] === action
    );
  return matched ? step : null;
}

function useStudyBotReply(
  pending: () => Quoridor | null,
  play: (before: Quoridor, action: string) => void
) {
  const timers = useTimers();
  createEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const action = chooseQuoridorAction(current, 'medium', () => 0);
      if (action !== null) play(current, action);
    }, 420);
    return () => timers.clearTimeout(timer);
  });
}

function playStudyCues(args: {
  readonly port: ReturnType<typeof useGameCuePort>;
  readonly before: Quoridor;
  readonly next: Quoridor;
  readonly action: string;
  readonly viewerSeat: number;
}): void {
  const { port, before, next, action, viewerSeat } = args;
  for (const cue of quoridorCues({
    before: encodeQuoridor(before),
    after: encodeQuoridor(next),
    action,
    mover: before.turn === viewerSeat ? 'viewer' : 'opponent',
  }))
    port.play(cue);
  if (next.winner !== null)
    port.play(next.winner === viewerSeat ? 'win' : 'lose');
}

function studyUndoLength(game: Quoridor, origin: Quoridor): number {
  const step =
    game.turn === origin.turn
      ? game.pawns.length
      : (game.turn - origin.turn + game.pawns.length) % game.pawns.length;
  return Math.max(origin.actions.length, game.actions.length - step);
}

function nextStudyHint(
  current: Quoridor,
  origin: Quoridor,
  exercise: PracticeLine | null
): string | null {
  const step = studyLineStep(current, origin, exercise);
  const planned = step !== null ? exercise?.actions[step] : undefined;
  return planned ?? chooseQuoridorAction(current, 'medium', () => 0);
}

function matchesStudyStep(
  before: Quoridor,
  origin: Quoridor,
  exercise: PracticeLine | null,
  action: string
): boolean {
  const step = studyLineStep(before, origin, exercise);
  if (step === null || exercise === null) return false;
  return (
    action === exercise.actions[step] && step + 1 >= exercise.actions.length
  );
}

function useStudyPractice(
  position: () => string,
  exercise: () => PracticeLine | null
) {
  const port = useGameCuePort();
  const start = createMemo(() =>
    practiceQuoridorStart(decodeQuoridor(position()))
  );
  const [game, setGame] = createSignal<Quoridor>(() => start());
  const [hint, setHint] = createSignal<string | null>(null);
  const [solved, setSolved] = createSignal(false);
  createEffect(start, (initial) => {
    setGame(initial);
    setHint(null);
    setSolved(false);
  });
  const pending = () => game().winner === null && game().turn !== start().turn;
  const canPlay = () => game().winner === null && !pending();
  function apply(before: Quoridor, action: string) {
    if (before !== game()) return;
    const next = playQuoridor(before, action);
    if (!next) return;
    if (matchesStudyStep(before, start(), exercise(), action)) setSolved(true);
    setHint(null);
    setGame(next);
    playStudyCues({ port, before, next, action, viewerSeat: start().turn });
  }
  useStudyBotReply(() => (pending() ? game() : null), apply);
  return {
    start,
    game,
    canPlay,
    changed: () => game().actions.length > start().actions.length,
    hint,
    solved,
    exercise,
    suggest: () => {
      if (!canPlay()) return;
      setHint(nextStudyHint(game(), start(), exercise()));
      port.play('puzzle-hint');
    },
    reset: (undo: boolean) => {
      setHint(null);
      setSolved(false);
      const keep = studyUndoLength(game(), start());
      setGame(
        undo ? replayQuoridor(game().mode, game().actions, keep) : start()
      );
    },
    play: (action: string) => {
      if (canPlay()) apply(game(), action);
    },
  };
}

function studyStatusText(model: ReturnType<typeof useStudyPractice>): string {
  const game = model.game();
  const exercise = model.exercise();
  if (game.winner !== null)
    return game.winner === model.start().turn
      ? t`You won this line!`
      : t`A rival won. Undo to try another defense.`;
  const hint = model.hint();
  if (model.canPlay() && hint !== null)
    return t`Try ${hint} and check how every shortest path responds.`;
  if (model.solved() && exercise !== null && exercise.explanation !== '')
    return exercise.explanation;
  if (!model.canPlay()) return t`Bot is thinking…`;
  const seat = quoridorPlayerName(game, game.turn);
  return t`Your turn · ${seat}`;
}

function StudyActions(props: {
  model: ReturnType<typeof useStudyPractice>;
  next: (() => void) | null;
}) {
  const operations = () => [
    {
      id: 'hint',
      intent: 'suggest-move' as const,
      label: t`Hint`,
      testId: 'quoridor-study-hint',
      run: props.model.suggest,
      enabled: props.model.canPlay(),
    },
    {
      id: 'undo',
      intent: 'undo' as const,
      label: t`Undo`,
      testId: 'quoridor-study-undo',
      run: () => props.model.reset(true),
      enabled: props.model.changed(),
    },
    {
      id: 'restart',
      intent: 'restart' as const,
      label: t`Restart`,
      testId: 'quoridor-study-restart',
      run: () => props.model.reset(false),
      enabled: props.model.changed(),
    },
    ...(props.next === null
      ? []
      : [
          {
            id: 'next',
            intent: 'take-control' as const,
            label: t`Next exercise`,
            testId: 'quoridor-study-next',
            run: props.next,
            enabled: true,
          },
        ]),
  ];
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={operations()}
    />
  );
}

function StudyStatus(props: {
  model: ReturnType<typeof useStudyPractice>;
  index: number;
  count: number;
}) {
  const seat = () =>
    present(QUORIDOR_SIDES[props.model.start().turn], 'study seat');
  return (
    <Section purpose="turn">
      <Side
        player={{
          gameId:
            props.model.start().mode === 'hill'
              ? QUORIDOR_IDS.hill
              : QUORIDOR_IDS.classic,
          side: seat(),
        }}
      />
      <Show when={props.model.exercise()} keyed>
        {(exercise) => (
          <Narrative purpose="metadata">
            {props.count > 1
              ? `${exercise.title} · ${props.index + 1} of ${props.count}`
              : exercise.title}
          </Narrative>
        )}
      </Show>
      <Narrative purpose="instruction">
        {studyStatusText(props.model)}
      </Narrative>
    </Section>
  );
}

function useStudyDeck(props: GameStudyProps, mode: () => QuoridorMode) {
  const provided = createMemo(() =>
    (props.exercises ?? []).filter(isPlayableStudyExercise)
  );
  const deck = createMemo(() => {
    const custom = provided();
    if (custom.length > 0) return custom;
    return props.position === undefined ? builtInStudyExercises(mode()) : [];
  });
  const [index, setIndex] = createSignal(0);
  createEffect(deck, () => {
    setIndex(0);
  });
  const active = createMemo(() => deck()[index()] ?? null);
  const position = () =>
    active()?.position ?? props.position ?? encodeQuoridor(newQuoridor(mode()));
  const next = () =>
    setIndex((i) => (deck().length > 0 ? (i + 1) % deck().length : 0));
  return { deck, index, active, position, next };
}

export function QuoridorStudy(
  props: GameStudyProps & { readonly defaultMode?: QuoridorMode }
): JSX.Element {
  const mode = () => props.defaultMode ?? 'classic';
  const deckState = useStudyDeck(props, mode);
  const model = useStudyPractice(deckState.position, deckState.active);
  return (
    <GameActivity
      activity="practice"
      startMove={model.start().actions.length + 1}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={
          <StudyStatus
            model={model}
            index={deckState.index()}
            count={deckState.deck().length}
          />
        }
        commands={
          <StudyActions
            model={model}
            next={deckState.deck().length > 1 ? deckState.next : null}
          />
        }
      >
        <Playfield source="practice">
          <Board
            position={encodeQuoridor(model.game())}
            orientation={present(
              QUORIDOR_SIDES[model.start().turn],
              'study orientation'
            )}
            interactive={model.canPlay()}
            syncKey={0}
            setup={null}
            hand={null}
            committed={[]}
            commitment={null}
            testId="quoridor-study-board"
            onAction={model.play}
            suggested={model.hint()}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

function renderStudy(props: GameStudyProps, mode: QuoridorMode): JSX.Element {
  return (
    <QuoridorStudy
      position={props.position}
      exercises={props.exercises}
      onExit={props.onExit}
      defaultMode={mode}
    />
  );
}

export function QuoridorClassicStudy(props: GameStudyProps): JSX.Element {
  return renderStudy(props, 'classic');
}

export function QuoridorHillStudy(props: GameStudyProps): JSX.Element {
  return renderStudy(props, 'hill');
}
