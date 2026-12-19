import type {
  LessonStep,
  PracticeBoardProps,
} from '@libs/how-to-play-client-ts/lesson';
import {
  decodeQuoridor,
  encodeQuoridor,
  pawnMoves,
  type Quoridor,
  type QuoridorMode,
  quoridorGoal,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  evaluateTrial,
  type RouteTrial,
  raceLimit,
  trialAction,
  trialExample,
  trialRounds,
  trialStart,
} from '@libs/quoridor-shared-ts/quoridor-training';
import { plural, t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

import { quoridorPlayerName } from '@pkgs/quoridor-board-client-ts/position';

import { createSignal } from 'solid-js';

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

function raceCopy(mode: QuoridorMode, trial: RouteTrial) {
  if (trial === 'jump') return jumpCopy(mode === 'hill');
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
    success: () =>
      defense
        ? t`One wall bought you the time to finish first.`
        : t`You won the race within the turn limit.`,
  };
}

export function routeTrial(mode: QuoridorMode, trial: RouteTrial): LessonStep {
  const start = trialStart(mode, trial);
  const detour = trial === 'detour';
  const copy = detour ? detourCopy(mode === 'hill') : raceCopy(mode, trial);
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
          if (trial === 'jump' && canFinish(decodeQuoridor(position)))
            return t`You can still win from here. Look for a jump that lands on the goal.`;
          return mode === 'hill'
            ? t`South must reach e5 this turn. Undo a round to try a faster route.`
            : t`South must reach row 9 this turn. Undo a round to try a faster route.`;
        default:
          return null;
      }
    },
    initial: () => encodeQuoridor(start),
    play: (position, action) => trialAction(start, trial, position, action),
    reachedGoal: (position) => detour || decodeQuoridor(position).winner === 0,
    nextPrompt: (position) => {
      const game = decodeQuoridor(position);
      const left = raceLimit(mode, trial) - trialRounds(game, start);
      const replies = game.actions.slice(1 - game.pawns.length).join(' · ');
      if (!trialRounds(game, start))
        return t`Back at the start. Play as South.`;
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
  const [step, seek] = createSignal((): number | null => {
    attempt();
    return null;
  });
  let frames: readonly Quoridor[] | undefined;
  const line = () => (frames ??= trialExample(start, trial));
  const frame = () => (step() === null ? null : line()[step() ?? 0]);
  return { trial, available, step, seek, line, frame };
}
