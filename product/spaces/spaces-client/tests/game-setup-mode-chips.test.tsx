import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { GameSetupMode, GameSetupModeContext } from '../src/game-setup-mode';

function renderSetup(content: () => JSX.Element) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        {content()}
      </TaskContext>
    </ClockProvider>
  ));
}

test('mode shows both supported games inline', () => {
  const onSelect = mock((_game: string) => {});
  renderSetup(() => (
    <GameSetupModeContext
      value={{
        segments: [
          { key: 'duel', label: 'Duel' },
          { key: 'trio', label: 'Trio' },
        ],
        selected: 'duel',
        onSelect,
      }}
    >
      <GameSetupMode activity="vs-bot" />
    </GameSetupModeContext>
  ));
  expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Duel' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Trio' }));
  expect(onSelect).toHaveBeenCalledWith('trio');
});

test('a player-count family labels its selector Players while rule variants stay Mode', () => {
  const onSelect = mock((_game: string) => {});
  const view = renderSetup(() => (
    <GameSetupModeContext
      value={{
        segments: [
          { key: 'race-2', label: '2 players', players: 2 },
          { key: 'race-3', label: '3 players', players: 3 },
          { key: 'race-4', label: '4 players', players: 4 },
        ],
        selected: 'race-2',
        onSelect,
      }}
    >
      <GameSetupMode activity="vs-bot" />
    </GameSetupModeContext>
  ));
  expect(screen.getByRole('radiogroup', { name: 'Players' })).toBeVisible();
  expect(screen.getByRole('radio', { name: '2' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  fireEvent.click(screen.getByRole('radio', { name: '3' }));
  expect(onSelect).toHaveBeenCalledWith('race-3');
  view.unmount();

  renderSetup(() => (
    <GameSetupModeContext
      value={{
        segments: [
          { key: 'board-classic', label: 'Classic', players: 2 },
          { key: 'board-four', label: 'Four-Player', players: 4 },
          { key: 'board-hill', label: 'King of the Hill', players: 4 },
        ],
        selected: 'board-classic',
        onSelect,
      }}
    >
      <GameSetupMode activity="vs-bot" />
    </GameSetupModeContext>
  ));
  expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Classic' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
});

test('matchmaking shows only supported player counts and respects host control', () => {
  const searches = [{ kind: 'matchmaking', screen: 'find' }] as const;
  renderSetup(() => (
    <GameSetupModeContext
      value={{
        segments: [
          { key: 'race', label: '2 players', players: 2, actions: searches },
          {
            key: 'race-3',
            label: '3 players',
            players: 3,
            actions: [{ kind: 'vs-bot', screen: 'bots' }],
          },
          { key: 'race-4', label: '4 players', players: 4, actions: searches },
        ],
        selected: 'race-4',
        onSelect: undefined,
      }}
    >
      <GameSetupMode activity="matchmaking" />
    </GameSetupModeContext>
  ));
  expect(screen.queryByRole('radio', { name: '3' })).toBeNull();
  expect(screen.getByRole('radio', { name: '2' })).toBeDisabled();
  expect(screen.getByTestId('game-modes')).toHaveAttribute(
    'data-value',
    'race-4'
  );
  expect(screen.getByRole('radio', { name: '4' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
});

test('opening the mode picker for longer rule names interrupts a pending match before a selection', async () => {
  const onOpen = mock(() => {});
  const onSelect = mock(() => {});
  renderSetup(() => (
    <GameSetupModeContext
      value={{
        segments: [
          { key: 'board-classic', label: 'Classic race across the board' },
          { key: 'board-four', label: 'Four-player race across the board' },
          { key: 'board-hill', label: 'Four-player king of the hill' },
        ],
        selected: 'board-classic',
        onSelect,
      }}
    >
      <GameSetupMode activity="matchmaking" onOpen={onOpen} />
    </GameSetupModeContext>
  ));
  const name = 'Four-player race across the board';
  expect(screen.queryByText(name)).toBeNull();
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('game-modes'));
  expect(await screen.findByText(name)).toBeVisible();
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onSelect).not.toHaveBeenCalled();
});
