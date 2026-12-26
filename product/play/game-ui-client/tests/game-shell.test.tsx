import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import {
  GameLobbyScreen,
  GameModeCard,
  GameOpponentCard,
} from '@product/game-ui-client/game-lobby';
import {
  GamePlayerChip,
  GamePlayerRail,
} from '@product/game-ui-client/game-player-rail';
import { SpectatorIndicator } from '@product/game-ui-client/spectator-indicator';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

test('the current turn belongs to the list item even when the viewer has a named place', () => {
  const [active, setActive] = createSignal(true);
  renderWithI18n(() => (
    <ThemeProvider>
      <GamePlayerRail aria-label="Players">
        <GamePlayerChip name="Near" placeTestId="near" active={active()} />
        <GamePlayerChip name="Far" active={!active()} />
      </GamePlayerRail>
    </ThemeProvider>
  ));
  const current = () =>
    screen
      .getAllByRole('listitem')
      .filter((item) => item.getAttribute('aria-current') === 'step');
  expect(current().map((item) => item.textContent)).toEqual(['Near']);
  setActive(false);
  flush();
  expect(current().map((item) => item.textContent)).toEqual(['Far']);
});

test('a wide lobby only splits when the second column has content', () => {
  const [options, showOptions] = createSignal(false);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 1440, height: 900 }}>
      <GameLobbyScreen
        screenId="setup"
        columns="two"
        aside={<Show when={options()}>Clock</Show>}
      >
        <GameModeCard eyebrow="Play" title="Round" />
      </GameLobbyScreen>
    </ThemeProvider>
  ));
  const lobby = view.container.querySelector(
    '[data-component="GameLobbyScreen"]'
  );
  expect(lobby?.getAttribute('data-columns')).toBe('one');
  showOptions(true);
  flush();
  expect(lobby?.getAttribute('data-columns')).toBe('two');
  expect(screen.getByRole('complementary').textContent).toBe('Clock');
});

test('empty opponent speech leaves a single identity in the setup row', () => {
  render(() => <GameOpponentCard avatar="A" name="Alex" line="" />);
  expect(screen.getAllByText('Alex')).toHaveLength(1);
});

test('a setup disclosure names its editor only while it is mounted', () => {
  render(() => (
    <ThemeProvider>
      <Details purpose="alternatives" title="Options" toggleTestId="options">
        Editor
      </Details>
    </ThemeProvider>
  ));
  const toggle = screen.getByRole('button');
  expect(toggle.hasAttribute('aria-controls')).toBe(false);
  fireEvent.click(toggle);
  const id = toggle.getAttribute('aria-controls');
  expect(id).toBeTruthy();
  expect(document.getElementById(id ?? '')?.textContent).toBe('Editor');
  fireEvent.click(toggle);
  expect(toggle.hasAttribute('aria-controls')).toBe(false);
  expect(screen.queryByText('Editor')).toBeNull();
});

test('spectating conveys disabled controls without relying on a hover tooltip', () => {
  renderWithI18n(() => (
    <ThemeProvider>
      <SpectatorIndicator />
    </ThemeProvider>
  ));
  expect(
    screen.getByRole('img', { name: 'Spectating; controls are disabled' })
  ).toBe(screen.getByTestId('spectator-indicator'));
});
