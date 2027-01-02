import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Subject } from '@platform/ui-semantic-client/semantic-state';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  SHARED_GAME_SCREEN,
  SPACE_MODE_OUTLINE,
  SPACE_MODE_OUTLINES,
} from '@product/game-menu-client/space-mode-outlines';
import type { Classroom } from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import { ClassroomView } from '@product/how-to-play-client/tour';
import type { JSX } from '@solidjs/web';

const GROUP_ORDER = ['play', 'puzzles', 'support'] as const;

// regression: game-menu-puzzle-stats-not-quiet
test('puzzle stats open from the quiet History and stats mode, keyed on the shared screen', () => {
  expect(SHARED_GAME_SCREEN.puzzleStats).toBe('stats');
  const owners = SPACE_MODE_OUTLINES.filter(
    (mode) =>
      mode.id === SHARED_GAME_SCREEN.puzzleStats ||
      mode.subScreens?.includes(SHARED_GAME_SCREEN.puzzleStats) === true
  );
  expect(owners.map((mode) => mode.id)).toEqual([
    SPACE_MODE_OUTLINE.history.id,
  ]);
  expect(SPACE_MODE_OUTLINE.history.group).toBe('support');
  expect(SPACE_MODE_OUTLINE.puzzleFeed.group).toBe('puzzles');
});

// regression: game-menu-retired-emphasis-caller
test('statistics stay beside play and puzzles in catalog order', () => {
  const orders = SPACE_MODE_OUTLINES.map((mode) => mode.order);
  expect(orders).toEqual(orders.toSorted((a, b) => a - b));
  const groups = SPACE_MODE_OUTLINES.map((mode) =>
    GROUP_ORDER.indexOf(mode.group)
  );
  expect(groups).not.toContain(-1);
  expect(groups).toEqual(groups.toSorted((a, b) => a - b));
  const ids = SPACE_MODE_OUTLINES.map((mode) => mode.id);
  expect(ids).toContain(SPACE_MODE_OUTLINE.vsBot.id);
  expect(ids).toContain(SPACE_MODE_OUTLINE.puzzleFeed.id);
  expect(ids.at(-2)).toBe(SPACE_MODE_OUTLINE.history.id);
});

// regression: game-menu-puzzles-show-books
test('each puzzle mode has its own artwork and the library is a file box, not books', () => {
  const puzzles = SPACE_MODE_OUTLINES.filter(
    (mode) => mode.group === 'puzzles'
  );
  const artwork = puzzles.map((mode) => {
    const view = renderWithI18n(() => (
      <Subject subject={mode.subject} use="destination" />
    ));
    const art = view.container
      .querySelector('svg[data-art]')
      ?.getAttribute('data-art');
    view.unmount();
    return art;
  });
  expect(puzzles.map((mode) => mode.id)).toEqual([
    SHARED_GAME_SCREEN.puzzlePacksHome,
    SHARED_GAME_SCREEN.puzzleFeedHome,
    SHARED_GAME_SCREEN.puzzleDaily,
    SHARED_GAME_SCREEN.puzzleSprint,
    SHARED_GAME_SCREEN.puzzleSurvival,
  ]);
  expect(artwork).toEqual([
    'file-box',
    'puzzle-piece',
    'calendar',
    'stopwatch',
    'heart',
  ]);
});

const TAGLINE = 'Drop discs and line up four';
const RULES =
  'Take turns dropping a disc into a column. Four in a row, column or diagonal wins.';

const LESSON: GameLesson = [
  {
    id: 'first-drop',
    title: () => 'First drop',
    objective: () => 'Drop a disc.',
    prompt: () => 'Drop a disc in the centre.',
    success: () => 'Dropped!',
    initial: () => 'start',
    play: () => null,
    Board: () => null,
  },
  {
    id: 'line-up-four',
    title: () => 'Line up four',
    objective: () => 'Connect four discs.',
    prompt: () => 'Drop the fourth disc.',
    success: () => 'Four in a row!',
    initial: () => 'start',
    play: () => null,
    Board: () => null,
  },
];

const ROOM: Classroom = {
  board: () => null,
  watching: () => false,
  choose: () => undefined,
  change: () => undefined,
  completed: () => false,
  finish: () => undefined,
};

function howToPlay(gameControl?: JSX.Element) {
  const { clock, timers } = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <ClassroomView
          title="Connect Four"
          summary={RULES}
          lesson={LESSON}
          room={ROOM}
          gameControl={gameControl}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

function times(text: string, whole: string): number {
  return whole.split(text).length - 1;
}

// regression: game-menu-tagline-repeats-rules
test.each([
  ['beside the game picker', true],
  ['without a game picker', false],
] as const)('how to play says its rules once %s', (_case, picker) => {
  const view = howToPlay(picker ? TAGLINE : undefined);
  const text = view.container.textContent ?? '';
  expect(times(RULES, text)).toBe(1);
  expect(times(TAGLINE, text)).toBe(picker ? 1 : 0);
  expect(view.getByRole('heading', { level: 1 }).textContent).toBe(
    picker ? 'How to play' : 'How to play Connect Four'
  );
  view.unmount();
});
