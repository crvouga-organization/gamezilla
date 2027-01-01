import { expect, test } from 'bun:test';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { useShownChoice } from '@platform/clock-client/shown-choice';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  GameHomeScreenView,
  type GameMenuChoiceView,
  HOW_TO_PLAY_CHOICE,
} from '@product/game-menu-client/game-home-screen-view';
import {
  type GameMenuPlace,
  useOpeningChoice,
} from '@product/game-menu-client/game-menu-places';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Loading, Show } from 'solid-js';

const CHOICES: readonly GameMenuChoiceView[] = [
  { screen: 'vs-bot', title: 'Play a bot' },
  { screen: 'history', title: 'History' },
];

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

const SAMPLE_STEP = {
  id: 'step-1',
  title: () => 'First step',
  objective: () => 'Try a move',
  prompt: () => 'Play a move',
  success: () => 'Done',
  initial: () => '',
  play: () => '1',
  Board: () => null,
};

const SAMPLE_LESSON: GameLesson = [
  SAMPLE_STEP,
  { ...SAMPLE_STEP, id: 'step-2', title: () => 'Second step' },
];

function menu(choices = CHOICES, active = () => true) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const opened: string[] = [];
  const places: GameMenuPlace[] = [];
  function Menu() {
    const shown = useShownChoice();
    return (
      <GameHomeScreenView
        title="Discs"
        gameId="fixture-game"
        active={active()}
        subtitle="Drop discs in a row"
        Study={() => null}
        lesson={SAMPLE_LESSON}
        choices={choices}
        onChoose={(choice) =>
          shown.openAfterShowing(choice, () => opened.push(choice))
        }
        opening={shown.opening()}
        place={{ screen: 'home' }}
        onOpen={(place) =>
          shown.openAfterShowing(
            place.screen === 'study'
              ? 'study'
              : place.screen === 'how-to-play'
                ? HOW_TO_PLAY_CHOICE
                : `place:${place.screen}`,
            () => places.push(place)
          )
        }
      />
    );
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={screen.port}>
      <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
        <Menu />
      </TaskContext>
    </ClockProvider>
  ));
  const tap = (choice: string): void => {
    view.getByTestId(`game-choice-${choice}`).click();
    flush();
  };
  const busy = (choice: string): string | null =>
    view.getByTestId(`game-choice-${choice}`).getAttribute('aria-busy');
  const paintThenRun = (): void => {
    screen.paint();
    clock.advance(0);
    flush();
  };
  return { view, opened, places, tap, busy, paintThenRun };
}

const WITH_PUZZLES = [
  ...CHOICES,
  { screen: 'puzzle', title: 'Puzzle Feed' },
  { screen: 'puzzle-daily', title: 'Daily Puzzle' },
  { screen: 'puzzle-sprint', title: 'Puzzle Sprint' },
  { screen: 'puzzle-survival', title: 'Puzzle Survival' },
];

test('Escape returns to More puzzles, and selecting a mode marks that row busy until navigation', () => {
  const { view, opened, tap, busy, paintThenRun } = menu(WITH_PUZZLES);
  const more = view.getByTestId('game-choice-puzzle-modes');
  more.focus();
  tap('puzzle-modes');
  paintThenRun();
  const dialog = view.getByRole('dialog', { name: 'More puzzles' });
  expect(dialog.contains(document.activeElement)).toBe(true);
  dialog.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  );
  flush();
  paintThenRun();
  expect(document.activeElement).toBe(more);
  expect(view.queryByRole('dialog')).toBeNull();
  tap('puzzle-modes');
  paintThenRun();
  tap('puzzle-survival');
  expect(opened).toEqual([]);
  expect(busy('puzzle-modes')).toBe('true');
  expect(busy('puzzle')).toBeNull();
  paintThenRun();
  expect(opened).toEqual(['puzzle-survival']);
  expect(busy('puzzle-modes')).toBeNull();
  view.unmount();
});

test('a room changing screens dismisses the local chooser even after returning home', () => {
  const [active, setActive] = createSignal(true);
  const { view, opened, tap, paintThenRun } = menu(WITH_PUZZLES, active);
  tap('puzzle-modes');
  paintThenRun();
  expect(view.getByRole('dialog')).toBeTruthy();
  setActive(false);
  flush();
  paintThenRun();
  setActive(true);
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(opened).toEqual([]);
  view.unmount();
});

// regression: game-screen-built-before-the-tap-showed
test('a tapped choice shows it is opening before the screen is built', () => {
  const { view, opened, tap, busy, paintThenRun } = menu();

  tap('vs-bot');

  expect(busy('vs-bot')).toBe('true');
  expect(busy('history')).toBeNull();
  expect(opened).toEqual([]);

  paintThenRun();

  expect(opened).toEqual(['vs-bot']);
  expect(busy('vs-bot')).toBeNull();
  view.unmount();
});

test('only the last choice tapped before the frame opens', () => {
  const { view, opened, tap, paintThenRun } = menu();

  tap('vs-bot');
  tap('history');
  paintThenRun();

  expect(opened).toEqual(['history']);
  view.unmount();
});

test('tapping the same pending choice before paint keeps its scheduled frame', () => {
  const { view, opened, tap, busy, paintThenRun } = menu();

  tap('vs-bot');
  expect(busy('vs-bot')).toBe('true');

  tap('vs-bot');
  expect(busy('vs-bot')).toBe('true');
  expect(opened).toEqual([]);

  paintThenRun();
  expect(opened).toEqual(['vs-bot']);
  expect(busy('vs-bot')).toBeNull();
  view.unmount();
});

test('How to play and Study mark busy and paint before opening', () => {
  const { view, places, tap, busy, paintThenRun } = menu();

  tap('how-to-play');
  expect(busy('how-to-play')).toBe('true');
  expect(places).toEqual([]);

  paintThenRun();
  expect(places).toEqual([{ screen: 'how-to-play' }]);
  expect(busy('how-to-play')).toBeNull();

  tap('study');
  expect(busy('study')).toBe('true');
  expect(places).toEqual([{ screen: 'how-to-play' }]);

  paintThenRun();
  expect(places).toEqual([{ screen: 'how-to-play' }, { screen: 'study' }]);
  expect(busy('study')).toBeNull();
  view.unmount();
});

test('a tapped choice stays on screen and busy until its screen is downloaded', async () => {
  const { clock, timers } = createHarnessClock();
  const painted = paintedScreen();
  const download = Promise.withResolvers<{ Board: () => JSX.Element }>();
  const Board = deferredComponent(() => download.promise, 'Board');
  const room = { answer: (): void => undefined };
  function Menu() {
    const [screen, setScreen] = createSignal('home');
    const shown = useOpeningChoice(screen);
    return (
      <Loading fallback={<Observation testId="blank" />}>
        <Show when={screen() === 'home'} fallback={<Board />}>
          <GameHomeScreenView
            title="Discs"
            gameId="fixture-game"
            subtitle="Drop discs in a row"
            choices={CHOICES}
            onChoose={(choice) =>
              shown.openAfterShowing(choice, () => {
                room.answer = () => setScreen(choice);
              })
            }
            opening={shown.opening()}
            place={{ screen: 'home' }}
            onOpen={() => undefined}
          />
        </Show>
      </Loading>
    );
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={painted.port}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Menu />
      </TaskContext>
    </ClockProvider>
  ));
  const busy = (choice: string): string | null =>
    view.getByTestId(`game-choice-${choice}`).getAttribute('aria-busy');
  view.getByTestId('game-choice-vs-bot').click();
  flush();
  painted.paint();
  clock.advance(0);
  flush();
  room.answer();
  flush();

  expect(busy('vs-bot')).toBe('true');
  expect(busy('history')).toBeNull();
  expect(view.queryByTestId('blank')).toBeNull();

  download.resolve({ Board: () => <Observation testId="board" /> });
  await view.findByTestId('board');
  expect(view.queryByTestId('game-choice-vs-bot')).toBeNull();
  view.unmount();
});
