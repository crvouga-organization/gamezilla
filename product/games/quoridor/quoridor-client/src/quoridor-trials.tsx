import { plural, t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadySignal } from '@platform/clock-client/steady';
import type { GameStudyProps } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type {
  LessonStep,
  PracticeBoardProps,
} from '@product/how-to-play-client/lesson';
import { quoridorPlayerName } from '@product/quoridor-board-client/position';
import {
  decodeQuoridor,
  encodeQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';
import { evaluateQuoridor } from '@product/quoridor-shared/quoridor-bot';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  quoridorGoal,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';
import {
  evaluateTrial,
  type RouteTrial,
  raceLimit,
  solvesQuoridorRetry,
  trialAction,
  trialExample,
  trialRounds,
  trialStart,
} from '@product/quoridor-shared/quoridor-training';
import { createMemo, createSignal, Show } from 'solid-js';
import { quoridorGuide, quoridorVerdict } from './quoridor-review';

const Board = deferredComponent(
  () => import('./quoridor-board'),
  'QuoridorBoard'
);
const PracticeBoard = deferredComponent(
  () => import('./quoridor-board'),
  'PracticeBoard'
);

function detourCopy(mode: QuoridorMode) {
  const hill = mode === 'hill';
  const fourPlayer = mode !== 'classic';
  return {
    title: () => t`Design a detour`,
    objective: () => t`Delay North without changing another route length.`,
    challenge: () =>
      hill
        ? t`Add four steps to North’s route with one wall. Keep the other three distances unchanged.`
        : fourPlayer
          ? t`Add two steps to North’s route with one wall. Keep the other three distances unchanged.`
          : t`Add two steps to North’s route with one wall. Keep your distance unchanged.`,
    prompt: () =>
      hill
        ? t`Use the upright wall beside d6 as one side of a corner. Block North’s straight path.`
        : t`The wall beside d6 already closes one exit. Extend the detour to the right.`,
    explanation: () =>
      t`Compare routes and select a pawn to see every shortest path. Counts ignore pawns and jumps. Slide between gaps to compare walls. Release over a square to cancel or in a gap to keep the preview.`,
    success: () =>
      t`You made North walk around the corner without slowing anyone else.`,
  };
}

function canFinish(game: Quoridor) {
  return pawnMoves(game).some((cell) => quoridorGoal(game, 0, cell));
}

function jumpCopy(hill: boolean) {
  return {
    title: () => t`Set up the jump`,
    objective: () => t`Use a rival’s next move to jump to victory.`,
    challenge: () =>
      hill
        ? t`Reach the hill on e5 in two turns as South. Where will West and East move?`
        : t`Reach row 9 in two turns as South. Where will North move?`,
    prompt: () =>
      hill
        ? t`Try d4. West will move to d5. The wall behind West opens a diagonal jump to the hill.`
        : t`Try d8. North will move to e8. The wall to the right of North opens a diagonal jump to e9.`,
    explanation: () =>
      t`Runners move as close to their goal as they can. Stand next to a square a runner will enter. If the square beyond is open, jump straight over. If a wall blocks that jump, look for a landing on either side of the runner.`,
    success: () =>
      hill
        ? t`You reached e5 in two turns. From d4 you can jump around West. From e3 you can jump straight over East.`
        : t`You reached e9 in two turns. From d8 you can jump around North. From e7 you can jump straight over North.`,
  };
}

function finishCopy(mode: QuoridorMode) {
  return {
    title: () => t`Jump to victory`,
    objective: () => t`Win in one move as South.`,
    challenge: () =>
      t`Find a landing that ends the race before another pawn can move.`,
    prompt: () =>
      mode === 'hill'
        ? t`Look behind the pawn on d5. The wall opens a diagonal landing.`
        : t`Look beyond North on e8. Can you reach the far row now?`,
    explanation: () =>
      t`A double circle marks a straight jump. A diamond marks a diagonal jump. The hill keeps its star.`,
    success: () => t`You reached the goal in one jump.`,
  };
}

function raceCopy(mode: QuoridorMode, trial: RouteTrial) {
  if (trial === 'jump') return jumpCopy(mode === 'hill');
  if (trial === 'finish') return finishCopy(mode);
  if (trial === 'parity')
    return {
      title: () => t`Win the tie`,
      objective: () => t`Reach the goal in two turns.`,
      challenge: () =>
        t`Your nearest rival is also two steps away. Make the first move count.`,
      prompt: () => t`Compare routes before spending a wall.`,
      explanation: () =>
        t`With equal distances, moving first wins the race if neither runner gets a jump.`,
      success: () => t`You won by a single turn.`,
    };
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
          : mode === 'four'
            ? t`Reach e5 as the runners converge. Look for a jump over North.`
            : t`Stop one square short of a face-off. Spend a turn on a wall and let North approach so you can jump.`,
    explanation: () =>
      t`Runners move after you, choosing the landing closest to their goal. They can jump. Route lengths count walking steps around walls, ignoring pawns. Undo takes back a full round.`,
    success: () =>
      defense
        ? t`One wall bought you the time to finish first.`
        : t`You won the race within the turn limit.`,
  };
}

function trialCopy(mode: QuoridorMode, trial: RouteTrial) {
  return trial === 'trap'
    ? {
        ...detourCopy(mode),
        title: () => t`Close the corridor`,
        objective: () =>
          t`Add three steps to North’s path without slowing anyone else.`,
        challenge: () =>
          t`Force North to backtrack while leaving every pawn a way out.`,
        prompt: () => t`Find the gap between the two parallel walls.`,
        explanation: () =>
          t`Closing the near end forces North to walk back through the far end and around a side wall.`,
      }
    : trial === 'detour'
      ? detourCopy(mode)
      : raceCopy(mode, trial);
}

function timeoutPrompt(trial: RouteTrial, game: Quoridor) {
  if (trial === 'finish')
    return t`That leaves the race unfinished. Try jumping over the adjacent pawn.`;
  if (trial === 'parity')
    return t`Keep moving toward your goal. Undo the round if you lost a turn.`;
  if (trial === 'jump' && canFinish(game))
    return t`You can still win from here. Look for a jump that lands on the goal.`;
  return game.mode === 'hill'
    ? t`South must reach e5 this turn. Undo a round to try a faster route.`
    : t`South must reach row 9 this turn. Undo a round to try a faster route.`;
}

export function routeTrial(mode: QuoridorMode, trial: RouteTrial): LessonStep {
  const start = trialStart(mode, trial);
  const detour = trial === 'detour' || trial === 'trap';
  const copy = trialCopy(mode, trial);
  return {
    id: 'route-' + trial,
    ...copy,
    mistakePrompt: (action, position) => {
      const result = evaluateTrial(start, trial, position, action);
      switch (result.kind) {
        case 'need-wall':
          return t`Moving South uses your turn. Place one wall to delay North.`;
        case 'short':
          return t`North’s extra steps with this wall: ${result.delay}. Aim for at least ${result.target}.`;
        case 'collateral': {
          const name = quoridorPlayerName(start, result.seat);
          return t`${name} would need ${result.after} steps instead of ${result.before}. Only North’s route should change.`;
        }
        case 'runner': {
          const name = quoridorPlayerName(start, result.seat);
          return t`${name} would win on ${result.landing} before South moves again. Block that approach.`;
        }
        case 'timeout':
          return timeoutPrompt(trial, result.game);
        default:
          return null;
      }
    },
    initial: () => encodeQuoridor(start),
    play: (position, action) => trialAction(start, trial, position, action),
    reachedGoal: (position) => detour || decodeQuoridor(position).winner === 0,
    nextPrompt: (position) => {
      const game = decodeQuoridor(position);
      const rounds = trialRounds(game, start);
      if (!rounds) return copy.challenge();
      const left = raceLimit(mode, trial) - rounds;
      const replies = game.actions.slice(1 - game.pawns.length).join(' · ');
      if (trial === 'jump' && left === 1 && !canFinish(game))
        return t`Runners played ${replies}. No jump reaches the goal from here. Undo the round and move closer to a runner’s landing square.`;
      const turns = plural(left, {
        one: 'South has one turn left.',
        other: 'South has # turns left.',
      });
      return t`Runners played ${replies}. ${turns}`;
    },
    Board: trialBoard(start, trial, copy.prompt),
  };
}

function trialBoard(
  start: Quoridor,
  trial: RouteTrial,
  prompt: () => string
): LessonStep['Board'] {
  return (props) => {
    const example = createTrialExample(props, start, trial);
    const position = () => {
      const frame = example.frame();
      return frame ? encodeQuoridor(frame) : props.position;
    };
    return (
      <Board
        position={position()}
        orientation="white"
        interactive={!example.frame() && !props.complete && !props.readOnly}
        syncKey={props.syncKey}
        onAction={(action) => {
          if (!example.frame()) props.onAction(action);
        }}
        testId="practice-board"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        sound
        training={{
          start,
          trial,
          example,
          hint: props.showGuide && !example.frame() ? prompt() : undefined,
        }}
      />
    );
  };
}

function createTrialExample(
  props: PracticeBoardProps,
  start: Quoridor,
  trial: RouteTrial
) {
  const available = () => props.showGuide && !props.complete && !props.readOnly;
  const attempt = () => [props.position, props.syncKey, available()];
  const [step, setStep] = createSteadySignal(
    attempt,
    (): number | null => null
  );
  const entry = useContinuation();
  const playback = useContinuation();
  let frames: readonly Quoridor[] | undefined;
  const line = () => (frames ??= trialExample(start, trial));
  const frame = () => (step() === null ? null : line()[step() ?? 0]);
  function seek(index: number | null) {
    setStep(index);
    if (index === null) entry.resume();
    else if (index === 0 || index === line().length - 1) playback.resume();
  }
  return { trial, available, step, seek, line, frame, entry, playback };
}

type StudyProps = GameStudyProps & { readonly mode?: QuoridorMode };

function practicePosition(
  position: string | undefined,
  mode: QuoridorMode = 'classic'
) {
  const game = position ? decodeQuoridor(position) : trialStart(mode, 'finish');
  return encodeQuoridor(
    game.winner === null ? game : trialStart(game.mode, 'finish')
  );
}

function createRetryHints(
  game: () => Quoridor,
  choices: () => ReturnType<typeof evaluateQuoridor>,
  answer: () => string | undefined
) {
  const [count, setCount] = createSignal(0);
  const steps = createMemo(
    () => quoridorGuide(game(), choices(), answer())?.steps ?? []
  );
  return {
    current: () => steps()[count() - 1],
    available: () => count() < steps().length,
    label: () => {
      if (!count()) return t`Show hint`;
      return count() === steps().length - 1 ? t`Show move` : t`Next hint`;
    },
    next: () => setCount((n) => Math.min(n + 1, steps().length)),
    reset: () => setCount(0),
  };
}

function solvedMessage(
  alternative: ReturnType<typeof quoridorVerdict>,
  explanation: string | undefined
) {
  if (alternative)
    return t`${alternative.label} also works. ${alternative.message}`;
  const message = explanation?.trim() ?? '';
  return message.length > 0 ? message : t`You found the suggested move.`;
}

function createPractice(props: StudyProps) {
  const [index, setIndex] = createSignal(0);
  const [attempt, setAttempt] = createSignal('');
  const line = () => props.exercises?.[index()];
  const start = createMemo(
    () => line()?.position ?? practicePosition(props.position, props.mode)
  );
  const game = createMemo(() => decodeQuoridor(start()));
  const ply = () => game().actions.length + 1;
  const ranked = createMemo(() => evaluateQuoridor(game()));
  const answer = () => line()?.actions[0] ?? ranked()[0]?.action;
  const hint = createRetryHints(game, ranked, answer);
  const accepts = (action: string) =>
    solvesQuoridorRetry(ranked(), answer(), action);
  const solved = () => attempt() !== '' && accepts(attempt());
  const position = createMemo(() => {
    const next = solved() ? playQuoridor(game(), attempt()) : null;
    return next ? encodeQuoridor(next) : start();
  });
  const reset = (next: number) => {
    setAttempt('');
    hint.reset();
    setIndex(next);
  };
  const feedback = createMemo(() =>
    attempt() ? quoridorVerdict(game(), attempt(), ply(), ranked()) : null
  );
  const status = () => {
    const result = feedback();
    if (solved()) {
      return solvedMessage(
        attempt() === answer() ? null : result,
        line()?.explanation
      );
    }
    const clue = hint.current();
    if (clue) return clue.message;
    if (result) return t`${result.score}. ${result.message} Try again.`;
    return t`Find the recommended move from this position.`;
  };
  return {
    index,
    line,
    ply,
    position,
    solved,
    setAttempt: (action: string) => {
      if (solved()) return;
      const clean = !attempt() && !hint.current();
      setAttempt(action);
      hint.reset();
      if (clean && accepts(action)) line()?.onSolved?.();
    },
    status,
    hint,
    reset,
  };
}

function nextExerciseIndex(current: number, count: number | undefined): number {
  const total = count ?? 1;
  assert.positiveInteger(
    total,
    'exercise count must be positive when cycling practice positions'
  );
  return (current + 1) % total;
}

export function QuoridorStudy(props: StudyProps) {
  const model = createPractice(props);
  const title = () => {
    const exercise = model.line();
    if (!exercise) return t`Practice a position`;
    if (props.position === undefined) return exercise.title;
    const number = model.ply();
    return t`Retry move ${number}`;
  };
  const next = () =>
    model.reset(nextExerciseIndex(model.index(), props.exercises?.length));
  return (
    <Section purpose="exercise" testId="quoridor-exercise">
      <Section purpose="responses">
        <Narrative purpose="distance">{title()}</Narrative>
        <Show when={!model.solved() && model.hint.available()}>
          <Action
            scope="item"
            purpose="support"
            label={model.hint.label()}
            run={model.hint.next}
          />
        </Show>
      </Section>
      <Narrative purpose="distance" update="event">
        {model.status()}
      </Narrative>
      <PracticeBoard
        syncKey={model.index()}
        hintCells={model.hint.current()?.cells}
        position={model.position()}
        interactive={!model.solved()}
        testId="study-board"
        onAction={model.setAttempt}
      />
      <Section purpose="responses">
        <Action
          scope="item"
          purpose="alternative"
          label={t`Try again`}
          run={() => model.reset(model.index())}
        />
        <Show when={(props.exercises?.length ?? 0) > 1}>
          <Action
            scope="item"
            purpose="support"
            label={t`Next position`}
            run={next}
          />
        </Show>
        <Action
          scope="item"
          purpose="support"
          label={t`Exit practice`}
          run={props.onExit}
        />
      </Section>
    </Section>
  );
}
