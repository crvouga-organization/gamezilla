import type { LessonStep } from '@libs/how-to-play-client-ts/lesson';
import {
  decodeQuoridor,
  encodeQuoridor,
  playQuoridor,
  type QuoridorMode,
} from '@libs/quoridor-shared-ts/quoridor';
import { QUORIDOR_SIDES } from '@libs/quoridor-shared-ts/quoridor-rules';
import {
  type RouteTrial,
  raceLimit,
  trialAction,
  trialRounds,
  trialStart,
} from '@libs/quoridor-shared-ts/quoridor-training';
import { plural, t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, Show } from 'solid-js';
import { quoridorCompanion, quoridorVerdict } from './quoridor-review';

const Board = deferredComponent(
  () => import('./quoridor-board'),
  'QuoridorBoard'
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
    mistakePrompt: () =>
      t`Check each distance before you commit. Only North should take a longer route.`,
    success: () =>
      t`You made North walk around the corner without slowing anyone else.`,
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
    mistakePrompt: () =>
      t`That leaves the race unfinished. Try jumping over the adjacent pawn.`,
    success: () => t`You reached the goal in one jump.`,
  };
}

function raceCopy(mode: QuoridorMode, trial: RouteTrial) {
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
      mistakePrompt: () =>
        t`Keep moving toward your goal. Undo the round if you lost a turn.`,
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
  const detour = trial === 'detour' || trial === 'trap';
  return {
    id: 'route-' + trial,
    ...(trial === 'trap'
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
      : detour
        ? detourCopy(mode)
        : raceCopy(mode, trial)),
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

function createPractice(props: StudyProps) {
  const [index, setIndex] = createSignal(0);
  const [attempt, setAttempt] = createSignal('');
  const [hint, setHint] = createSignal(false);
  const line = () => props.exercises?.[index()];
  const start = createMemo(
    () => line()?.position ?? practicePosition(props.position, props.mode)
  );
  const game = createMemo(() => decodeQuoridor(start()));
  const suggestion = createMemo(() => quoridorCompanion.suggest(start()));
  const answer = () => line()?.actions[0] ?? suggestion()?.action;
  const solved = () => attempt() !== '' && attempt() === answer();
  const position = createMemo(() => {
    const next = solved() ? playQuoridor(game(), attempt()) : null;
    return next ? encodeQuoridor(next) : start();
  });
  const reset = (next: number) => {
    setAttempt('');
    setHint(false);
    setIndex(next);
  };
  const feedback = createMemo(() =>
    attempt()
      ? quoridorVerdict(game(), attempt(), game().actions.length + 1)
      : null
  );
  const status = () => {
    if (solved())
      return line()?.explanation ?? t`You found the suggested move.`;
    if (hint()) return t`Try ${answer()}.`;
    const result = feedback();
    if (result) return t`${result.score}. ${result.message} Try again.`;
    return t`Find the recommended move from this position.`;
  };
  return {
    index,
    line,
    game,
    position,
    solved,
    setAttempt,
    status,
    setHint,
    reset,
  };
}

export function QuoridorStudy(props: StudyProps) {
  const model = createPractice(props);
  return (
    <Section purpose="exercise">
      <Narrative purpose="distance">
        {model.line()?.title ?? t`Practice a position`}
      </Narrative>
      <Narrative purpose="distance">{model.status()}</Narrative>
      <Board
        syncKey={model.index()}
        position={model.position()}
        interactive={!model.solved()}
        orientation={QUORIDOR_SIDES[model.game().turn] ?? 'white'}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        sound
        testId="study-board"
        onAction={model.setAttempt}
      />
      <Section purpose="pair">
        <Show when={!model.solved()}>
          <Action
            scope="item"
            purpose="support"
            label={t`Show hint`}
            run={() => model.setHint(true)}
          />
        </Show>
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
            run={() =>
              model.reset((model.index() + 1) % (props.exercises?.length ?? 1))
            }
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
