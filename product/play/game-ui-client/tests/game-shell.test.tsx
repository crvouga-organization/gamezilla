import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import {
  GameLobbyScreen,
  GameModeCard,
} from '@product/game-ui-client/game-lobby';
import type { GameSeatStat } from '@product/game-ui-client/game-player-parts';
import {
  GamePlayerChip,
  GamePlayerRail,
} from '@product/game-ui-client/game-player-rail';
import { SpectatorIndicator } from '@product/game-ui-client/spectator-indicator';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

test('the paired rail follows the number of mounted seats', () => {
  const [third, showThird] = createSignal(false);
  renderWithI18n(() => (
    <ThemeProvider>
      <GamePlayerRail aria-label="Players">
        <GamePlayerChip name="Near" />
        <GamePlayerChip name="Far" />
        <Show when={third()}>
          <GamePlayerChip name="Left" />
        </Show>
      </GamePlayerRail>
    </ThemeProvider>
  ));
  const rail = screen.getByRole('list', { name: 'Players' });
  expect(rail.getAttribute('data-paired')).toBe('true');
  showThird(true);
  flush();
  expect(rail.hasAttribute('data-paired')).toBe(false);
  expect(rail.getAttribute('data-seats-3plus')).toBe('true');
  showThird(false);
  flush();
  expect(rail.getAttribute('data-paired')).toBe('true');
});

test('the rail says a seat has something at its far edge until the last one leaves', () => {
  const [nearClock, showNear] = createSignal(false);
  const [far, showFar] = createSignal(true);
  renderWithI18n(() => (
    <ThemeProvider>
      <GamePlayerRail aria-label="Players">
        <GamePlayerChip
          name="Near"
          trailing={nearClock() ? '5:00' : undefined}
        />
        <Show when={far()}>
          <GamePlayerChip name="Far" trailing="4:00" />
        </Show>
      </GamePlayerRail>
    </ThemeProvider>
  ));
  flush();
  const rail = screen.getByRole('list', { name: 'Players' });
  const marked = () => rail.querySelectorAll('[data-has-trailing]').length;
  expect(rail.getAttribute('data-has-trailing')).toBe('true');
  expect(marked()).toBe(1);
  showNear(true);
  flush();
  expect(marked()).toBe(2);
  showFar(false);
  flush();
  expect(rail.getAttribute('data-has-trailing')).toBe('true');
  showNear(false);
  flush();
  expect(rail.hasAttribute('data-has-trailing')).toBe(false);
  expect(marked()).toBe(0);
});

// regression: player-name-drawn-over-its-figure
test('a seat says whether a line of facts stands under its name', () => {
  const [walls, setWalls] = createSignal<GameSeatStat | null>({
    label: 'Walls',
    value: '9',
  });
  const [passed, setPassed] = createSignal(false);
  renderWithI18n(() => (
    <ThemeProvider>
      <GamePlayerRail aria-label="Players">
        <GamePlayerChip
          name="Near"
          stat={walls()}
          tags={passed() ? 'Passed' : undefined}
        />
        <GamePlayerChip name="Far" />
      </GamePlayerRail>
    </ThemeProvider>
  ));
  flush();
  const marked = () =>
    screen
      .getAllByRole('listitem')
      .map((seat) => seat.querySelector('[data-has-facts="true"]') !== null);
  expect(marked()).toEqual([true, false]);
  setWalls(null);
  flush();
  expect(marked()).toEqual([false, false]);
  setPassed(true);
  flush();
  expect(marked()).toEqual([true, false]);
});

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

test('wide lobby settings appear in the same scrolling column', () => {
  const [options, showOptions] = createSignal(false);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 1440, height: 900 }}>
      <GameLobbyScreen
        screenId="setup"
        aside={<Show when={options()}>Clock</Show>}
      >
        <GameModeCard eyebrow="Play" title="Round" />
      </GameLobbyScreen>
    </ThemeProvider>
  ));
  const body = view.container.querySelector('[data-component="ScrollView"]');
  expect(screen.queryByText('Clock')).toBeNull();
  showOptions(true);
  flush();
  expect(body?.contains(screen.getByText('Clock'))).toBe(true);
  expect(screen.queryByRole('complementary')).toBeNull();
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
