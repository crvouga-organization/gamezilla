import { expect, test } from 'bun:test';
import {
  GameHomeScreenView,
  type GameMenuChoiceView,
} from '@libs/game-menu-client-ts/game-home-screen-view';
import { useShownChoice } from '@libs/game-menu-client-ts/use-shown-choice';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { flush } from 'solid-js';

const CHOICES: readonly GameMenuChoiceView[] = [
  { screen: 'vs-bot', title: 'Play a bot', caption: 'Practise' },
  { screen: 'history', title: 'History', caption: 'Your games' },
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

function menu() {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const opened: string[] = [];
  function Menu() {
    const shown = useShownChoice();
    return (
      <GameHomeScreenView
        title="Discs"
        gameId="fixture-game"
        subtitle="Drop discs in a row"
        choices={CHOICES}
        onChoose={(choice) =>
          shown.openAfterShowing(choice, () => opened.push(choice))
        }
        opening={shown.opening()}
        place={{ screen: 'home' }}
        onOpen={() => undefined}
      />
    );
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={screen.port}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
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
  return { view, opened, tap, busy, paintThenRun };
}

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
