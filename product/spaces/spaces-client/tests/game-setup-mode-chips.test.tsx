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

test('mode shows the current game and opens supported alternatives', () => {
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
  const trigger = screen.getByRole('button', { name: 'Mode Duel' });
  expect(screen.queryByRole('option')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByRole('option', { name: 'Duel' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  fireEvent.click(screen.getByRole('option', { name: 'Trio' }));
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
  fireEvent.click(screen.getByRole('button', { name: 'Players 2 players' }));
  fireEvent.click(screen.getByRole('option', { name: '3 players' }));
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
  expect(screen.getByRole('button', { name: 'Mode Classic' })).toBeTruthy();
});
