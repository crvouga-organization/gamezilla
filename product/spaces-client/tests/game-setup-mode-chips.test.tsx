import { expect, mock, test } from 'bun:test';

import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { fireEvent, screen } from '@solidjs/testing-library';
import { GameSetupMode, GameSetupModeContext } from '../src/game-setup-mode';

test('the game mode is picked from chips, not a tab bar', () => {
  const onSelect = mock((_game: string) => {});
  renderWithI18n(() => (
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
  const group = screen.getByRole('radiogroup', { name: 'Mode' });
  expect(group.closest('[data-component="ChipGroup"]')).not.toBeNull();
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.getByRole('radio', { name: 'Duel' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Trio' }));
  expect(onSelect).toHaveBeenCalledWith('trio');
});

test('a player-count family labels its setup chips Players while rule variants stay Mode', () => {
  const onSelect = mock((_game: string) => {});
  const view = renderWithI18n(() => (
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
  expect(screen.getByRole('radiogroup', { name: 'Players' })).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: '3 players' }));
  expect(onSelect).toHaveBeenCalledWith('race-3');
  view.unmount();

  renderWithI18n(() => (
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
  expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeTruthy();
});
