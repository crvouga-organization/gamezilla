import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  type GameLesson,
  type LessonStep,
  practiceBoard,
} from '@product/how-to-play-client/lesson';
import {
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  isLightCyclesHeading,
  type LightCyclesHeading,
} from '@product/light-cycles-shared/light-cycles-heading';
import { parseLightCyclesInput } from '@product/light-cycles-shared/light-cycles-input';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';

const TrainingBoard = deferredComponent(
  () => import('./light-cycles-board-view'),
  'LightCyclesPracticeBoard'
);

const config = lightCyclesConfig();
const step = createLightCyclesStep(config);

function advance(
  state: LightCyclesState,
  comet: LightCyclesHeading,
  ember?: LightCyclesHeading
): LightCyclesState {
  assert.positive(
    config.tickRate,
    'light cycles practice tickRate must be positive'
  );
  const input = (playerId: string, heading: LightCyclesHeading) => ({
    playerId,
    tick: state.phaseTick + 1,
    sequence: 1,
    value: { round: state.round, heading },
  });
  const inputs = [input('white', comet)];
  if (ember) inputs.push(input('black', ember));
  const deltaMs = 1000 / config.tickRate;
  let next = state;
  for (let frame = 1; frame <= config.movementTicks; frame++) {
    const tick = state.phaseTick + frame;
    next = step(next, frame === 1 ? inputs : [], {
      tick,
      deltaMs,
      elapsedMs: tick * deltaMs,
      random: () => 0,
    });
  }
  return next;
}

function atWall(start: LightCyclesState): LightCyclesState {
  const comet = present(start.riders[0], 'Comet starts in every arena');
  let state = start;
  for (let cell = 0; cell < comet.y; cell++) state = advance(state, 'up');
  return state;
}

function approachingRival(start: LightCyclesState): LightCyclesState {
  const comet = present(start.riders[0], 'Comet starts in every arena');
  const ember = present(start.riders[1], 'Ember starts in every arena');
  const across = ember.x - comet.x;
  const halfway = Math.floor(across / 2);
  const distance = (across + ember.y - comet.y) / 2;
  assert.positiveInteger(distance, 'the starting lanes meet at a shared cell');
  let state = start;
  for (let cell = 0; cell < distance - 1; cell++) {
    state = advance(
      state,
      cell < halfway ? 'right' : 'down',
      cell < across - halfway ? 'left' : 'up'
    );
  }
  return state;
}

function trainingArena(count: LightCyclesRiderCount) {
  const codec = lightCyclesPositionCodec(count);
  const Board = practiceBoard(TrainingBoard, {
    simulationInput: (input) => parseLightCyclesInput(input)?.heading ?? null,
  });
  const start = (): LightCyclesState => ({
    ...lightCyclesStart(count, 3),
    phase: 'running',
  });
  const read = (position: string) =>
    present(codec.decode(position), 'valid practice arena');
  return {
    Board,
    initial: () => codec.encode(start()),
    wall: () => codec.encode(atWall(start())),
    headOn: () => codec.encode(approachingRival(start())),
    turn: (position: string, heading: LightCyclesHeading) =>
      codec.encode(advance(read(position), heading)),
    escape: (position: string, action: string) => {
      if (!isLightCyclesHeading(action)) return null;
      const next = advance(read(position), action);
      return next.riders[0]?.alive ? codec.encode(next) : null;
    },
  };
}

type PracticeArena = ReturnType<typeof trainingArena>;

function trailStep(arena: PracticeArena): LessonStep {
  return {
    Board: arena.Board,
    initial: arena.initial,
    play: (position, action) =>
      action === 'up' ? arena.turn(position, 'up') : null,
    id: 'leave-a-trail',
    objective: () => t`Make a turn and leave a solid trail.`,
    title: () => t`Leave a trail`,
    explanation: () =>
      t`Riders move continuously and leave a solid light wall behind them. Steering left, right, up, or down changes direction at right angles.`,
    prompt: () =>
      t`Comet is riding right. Swipe up on the arena or press the Up arrow while the arena has focus.`,
    success: () =>
      t`Comet turned and left a solid trail behind. Every rider must avoid it.`,
  };
}

function openSpaceStep(
  arena: PracticeArena,
  initial: () => string
): LessonStep {
  return {
    Board: arena.Board,
    initial,
    play: (position, action) =>
      action === 'right' ? arena.turn(position, 'right') : null,
    id: 'stay-in-open-space',
    objective: () => t`Change direction without crossing your trail.`,
    title: () => t`Stay in open space`,
    explanation: () =>
      t`Crashing into the arena wall, an opponent’s trail, or your own trail eliminates your rider. The last rider still moving wins the round.`,
    prompt: () =>
      t`You cannot reverse into your own trail. Turn right into open ground.`,
    success: () => t`You stayed clear. The last rider moving wins the round.`,
  };
}

function laneStep(arena: PracticeArena, initial: () => string): LessonStep {
  return {
    Board: arena.Board,
    initial,
    play: (position, action) =>
      action === 'down' ? arena.turn(position, 'down') : null,
    id: 'carve-a-lane',
    objective: () => t`Drop into the open lower lane away from your trail.`,
    title: () => t`Carve a lane`,
    explanation: () =>
      t`Claiming large pockets of open floor gives you room to manoeuvre while forcing rivals into tighter corners.`,
    challenge: () =>
      t`Comet is riding right above open space. Turn into the lower half of the arena without crossing your trail.`,
    prompt: () => t`Turn down into the open lane below Comet.`,
    mistakePrompt: (action) =>
      action === 'left'
        ? t`Try again. You cannot reverse straight back into your own trail—turn down instead.`
        : null,
    success: () =>
      t`Clean turn! Claiming open lanes gives you room to outlast every rival.`,
  };
}

function chainStep(arena: PracticeArena, initial: () => string): LessonStep {
  return {
    Board: arena.Board,
    initial,
    play: (position, action, moveIndex) => {
      if (moveIndex === 0 && action === 'down')
        return arena.turn(position, 'down');
      if (moveIndex === 1 && action === 'right')
        return arena.turn(position, 'right');
      return null;
    },
    reachedGoal: (_position, moveCount) => moveCount >= 2,
    id: 'chain-two-turns',
    objective: () => t`Chain two turns in a row to weave through open space.`,
    title: () => t`Chain two turns`,
    explanation: () =>
      t`Planning one turn ahead prevents you from curling back into a closed loop and trapping yourself inside your own trail.`,
    challenge: () =>
      t`Weave forward in two turns: first head down into open space, then sweep right to avoid closing a loop on yourself.`,
    prompt: () => t`Start by turning down into the open lane.`,
    nextPrompt: () =>
      t`Now turn right into open ground—turning left would box you into your own trail.`,
    mistakePrompt: (action, _position, moveCount) =>
      moveCount === 1 && action === 'left'
        ? t`Try again. Turning left closes straight into your own trail—turn right into open space.`
        : null,
    success: () =>
      t`Two crisp turns! Planning one turn ahead keeps you from trapping yourself.`,
  };
}

function wallStep(arena: PracticeArena): LessonStep {
  return {
    Board: arena.Board,
    initial: arena.wall,
    play: arena.escape,
    id: 'turn-at-the-wall',
    title: () => t`Turn at the wall`,
    objective: () => t`Leave the edge without reversing into your trail.`,
    explanation: () =>
      t`Steer before the next cell. A turn along the edge keeps the center of the arena open for later.`,
    challenge: () =>
      t`Comet is heading up from the top row. Find a way out before the next move.`,
    prompt: () => t`Both lanes along the wall are clear. Turn left or right.`,
    mistakePrompt: (action) =>
      action === 'down'
        ? t`A reversal is ignored. Comet would keep going into the wall. Turn across the top row.`
        : t`There is no cell above Comet. Steer along the wall instead.`,
    success: () =>
      t`Comet is riding along the wall. Watch for trails before the next corner.`,
  };
}

function headOnStep(arena: PracticeArena): LessonStep {
  return {
    Board: arena.Board,
    initial: arena.headOn,
    play: arena.escape,
    id: 'avoid-a-head-on',
    title: () => t`Avoid a head-on crash`,
    objective: () => t`Keep clear of the cell another rider is about to enter.`,
    explanation: () =>
      t`Every rider moves together. When two riders enter the same cell, both crash even if it was empty.`,
    challenge: () =>
      t`Comet is heading down. Ember is coming up with one empty cell between you. Keep Comet alive.`,
    prompt: () =>
      t`Leave the middle cell to Ember. Steer left or right before the riders meet.`,
    mistakePrompt: (action) =>
      action === 'up'
        ? t`You cannot reverse. Turn out of Ember’s lane before you meet.`
        : t`Both riders would enter the same cell at once. Take a side lane.`,
    success: () =>
      t`You escaped the collision. Check where each rival will be on the next move.`,
  };
}

export function lightCyclesLesson(count: LightCyclesRiderCount): GameLesson {
  const arena = trainingArena(count);
  const afterUp = () => arena.turn(arena.initial(), 'up');
  const afterUpRight = () => arena.turn(afterUp(), 'right');
  return [
    trailStep(arena),
    openSpaceStep(arena, afterUp),
    laneStep(arena, afterUpRight),
    chainStep(arena, afterUpRight),
    wallStep(arena),
    headOnStep(arena),
  ];
}
