import {
  type GameLesson,
  type LessonStep,
  puzzleLessonStep,
} from '@libs/how-to-play-client-ts/lesson';
import { reviewSokobanDeadlock } from '@libs/sokoban-shared-ts/sokoban-cues';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import { decodeSokobanPosition } from '@libs/sokoban-shared-ts/sokoban-position';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanStarterPack } from '@libs/sokoban-shared-ts/sokoban-starter-pack';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

const SokobanPlayerView = deferredComponent(
  () => import('./sokoban-player'),
  'SokobanPlayerView'
);

const rules = sokobanPuzzleContent.rules;

function starter(id: string) {
  const entry = sokobanStarterPack.puzzles.find((puzzle) => puzzle.id === id);
  if (!entry) throw new Error(`Missing ${id} from Warehouse basics`);
  return entry;
}

const firstPush = starter('sokoban-starter-1');
const aroundCorner = starter('sokoban-starter-2');
const twoCrates = starter('sokoban-starter-3');
const planAhead = starter('sokoban-starter-4');

const longWalk = JSON.stringify({
  format: 1,
  rows: ['########', '#@ #   #', '#  # $.#', '#      #', '########'],
});
const wallTrap = JSON.stringify({
  format: 1,
  rows: ['#######', '#     #', '# @$ .#', '#     #', '#######'],
});

function readLesson(definition: string, state: string) {
  const board = decodeSokobanBoard(definition);
  if (!board.valid) return null;
  const position = decodeSokobanPosition(board.value, state);
  return position.valid
    ? { board: board.value, position: position.value }
    : null;
}

function isStuck(definition: string, state: string): boolean {
  const read = readLesson(definition, state);
  return (
    read !== null &&
    reviewSokobanDeadlock(read.board, read.position).report.deadlocked
  );
}

function walkPrompt(state: string): string {
  const worker = readLesson(longWalk, state)?.position.worker;
  return worker?.x === 4 && worker.y === 2
    ? t`Tap the crate to push it onto the goal.`
    : t`Tap the empty square behind the crate, on its left. The worker finds the way.`;
}

function moveWithoutTrapping(
  definition: string,
  state: string,
  action: string
) {
  const change = rules.apply(definition, state, action);
  return change.accepted && !isStuck(definition, change.state)
    ? change.state
    : null;
}

const UNDO = 'undo';

const step = (
  p: Parameters<typeof puzzleLessonStep>[2],
  options: { readonly undo?: boolean } = {}
) =>
  puzzleLessonStep(
    rules,
    (props) => (
      <SokobanPlayerView
        tour
        definition={props.definition}
        state={props.state}
        disabled={props.disabled}
        onAction={props.onAction}
        onUndo={options.undo ? () => props.onAction(UNDO) : undefined}
        pathPreview={props.pathPreview}
        context={props.context}
        onReturnToLibrary={props.onLeave}
      />
    ),
    p
  );

function stuckPrompt(count: number): string {
  return count === 0
    ? t`This crate was pushed against the top wall, and no goal is on that wall. Press Step back to undo the push.`
    : t`The crate can move again. Walk around to its left side and push it right, onto the goal.`;
}

const stuckCrate: Parameters<typeof puzzleLessonStep>[2] = {
  definition: wallTrap,
  id: 'free-a-stuck-crate',
  objective: () => t`Take back a push that can never be mended.`,
  title: () => t`Free a stuck crate`,
  explanation: () =>
    t`A crate against a wall can only slide along it, because you can never get behind it to push it away. With no goal on that wall, the puzzle is lost. The warning names the stuck crate, and undo takes back as many moves as you like.`,
  prompt: () => stuckPrompt(0),
  nextPrompt: (_state, count) => stuckPrompt(count),
  mistakePrompt: (_action, _state, count) =>
    count === 0
      ? t`No move can free this crate now. Press Step back to undo the push.`
      : t`That would trap the crate against a wall again. Push it from its left side.`,
  reachedGoal: (state) => rules.complete(wallTrap, state),
  success: () =>
    t`Solved. Before each push, check that the crate can still reach a goal. If it cannot, undo.`,
};

function stuckCrateLesson(): LessonStep {
  const freed = step({ ...stuckCrate, before: ['d', 'r'] }).initial;
  return {
    ...step({ ...stuckCrate, before: ['d', 'r', 'u'] }, { undo: true }),
    play: (state, action) => {
      if (!isStuck(wallTrap, state))
        return moveWithoutTrapping(wallTrap, state, action);
      return action === UNDO ? freed() : null;
    },
  };
}

export const sokobanLesson: GameLesson = [
  step({
    definition: firstPush.definition,
    accepts: (action) => action === 'r',
    id: 'line-up-the-push',
    objective: () => t`Position the worker behind a crate.`,
    title: () => t`Line up the push`,
    explanation: () =>
      t`In Sokoban you move a warehouse worker one square at a time and can only push crates forward—never pull them—so you must step behind a crate first.`,
    prompt: () =>
      t`Tap the square to the worker’s right, or press Right. Get behind the crate to push it.`,
    success: () =>
      t`You are beside the crate with an empty goal on its far side.`,
  }),
  step({
    definition: firstPush.definition,
    before: ['r'],
    accepts: (action) => action === 'r',
    id: 'push-onto-the-goal',
    objective: () => t`Push a crate onto its marked goal.`,
    title: () => t`Push onto the goal`,
    explanation: () =>
      t`Walking into a crate pushes it one square ahead when the space beyond it is clear. A puzzle is solved once every crate rests on a marked goal.`,
    prompt: () => t`Move right into the crate to push it onto the goal.`,
    success: () => t`Every crate is on a goal. You solved First push.`,
  }),
  {
    ...step({
      definition: longWalk,
      id: 'walk-by-tapping',
      objective: () => t`Cross the warehouse with one tap.`,
      title: () => t`Walk by tapping`,
      explanation: () =>
        t`Tap any square the worker can reach and the worker walks there by the shortest way around the walls and crates. Tap a crate beside the worker to push it, or drag a crate to where you want it. Swipes and arrow keys move one square at a time.`,
      prompt: () => walkPrompt(''),
      nextPrompt: walkPrompt,
      mistakePrompt: () =>
        t`That would push the crate against a wall. Get to its left side first.`,
      reachedGoal: (state) => rules.complete(longWalk, state),
      success: () =>
        t`One tap to walk and one to push. The worker never pushes a crate on the way.`,
    }),
    play: (state, action) => moveWithoutTrapping(longWalk, state, action),
  },
  step({
    definition: aroundCorner.definition,
    id: 'push-around-a-corner',
    objective: () =>
      t`Walk around a crate to change the direction you push it.`,
    title: () => t`Push around a corner`,
    explanation: () =>
      t`Because crates cannot be pulled, turning a crate around a corner requires leaving open space beside it so the worker can walk around to the new pushing side.`,
    prompt: () =>
      t`You can only push crates, never pull them. Push the crate one square down, then walk around its left side and push it right onto the goal.`,
    reachedGoal: (state) => rules.complete(aroundCorner.definition, state),
    success: () =>
      t`Nice steering! Changing direction means leaving room to step behind the crate on its new side.`,
  }),
  stuckCrateLesson(),
  step({
    definition: twoCrates.definition,
    id: 'push-two-crates',
    objective: () =>
      t`Deliver two crates onto goals without trapping either one.`,
    title: () => t`Push two crates`,
    explanation: () =>
      t`A crate pushed into a wall corner without a goal can never be rescued. Check that each push keeps enough room to reach the crate’s other sides.`,
    challenge: () =>
      t`Push both crates onto the two corner goals without pushing either crate against a dead wall.`,
    prompt: () =>
      t`Push the right crate up one square, step left around the lower crate to push it up and left onto the left goal, then finish pushing the right crate onto the right goal.`,
    reachedGoal: (state) => rules.complete(twoCrates.definition, state),
    success: () =>
      t`Both crates are home! Keeping space behind each crate prevents dead ends.`,
  }),
  step({
    definition: planAhead.definition,
    id: 'plan-the-order',
    objective: () => t`Decide which crate to move first in a tight corridor.`,
    title: () => t`Plan the order`,
    explanation: () =>
      t`You can only push one crate at a time. In tight rooms, clearing the blocking crate first—or working backward from the goals—reveals a safe sequence.`,
    challenge: () =>
      t`A crate pushed in the wrong order blocks the corridor. Place both crates onto the two goals.`,
    prompt: () =>
      t`Start by pushing the lower crate left out of the way, then loop clockwise around the top to guide each crate into its goal.`,
    reachedGoal: (state) => rules.complete(planAhead.definition, state),
    success: () =>
      t`Solved! In tight rooms, planning the final push backward from the goals reveals the right order.`,
  }),
];
