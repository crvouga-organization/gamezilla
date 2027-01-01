import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createTimerAnimationFramePort } from '@platform/clock-shared/frame-scheduler';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import {
  ColdSpacesShell,
  coldActionTarget,
  coldFocusTarget,
  coldPlayNow,
  coldSpacesTab,
  prepareColdAction,
} from '@product/app-root-client/cold-spaces-shell';
import { FreshLandingShell } from '@product/app-root-client/fresh-landing-shell';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { FreshLandingHome } from '@product/app-shell-client/fresh-landing-home';
import { PLAY_PATH } from '@product/quick-play-client/quick-play-kind';
import { SpacesScreenView } from '@product/spaces-client/spaces-screen-view';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

afterEach(cleanup);

const WORDS = '[data-component="EmptyState"]';

async function home(view: () => JSX.Element) {
  renderWithI18n(view);
  const ready = await screen.findByTestId(Handles.spacesListReady);
  const words = [...ready.querySelectorAll(WORDS)].map(
    (part) => part.textContent
  );
  const tabs = [...ready.querySelectorAll('[role="tab"]')].map((tab) => ({
    label: tab.textContent,
    id: tab.getAttribute('data-testid'),
  }));
  const actions = [...ready.querySelectorAll(`${WORDS} button`)].map(
    (button) => ({
      label: button.textContent,
      id: button.getAttribute('data-testid'),
      look: button.className,
    })
  );
  cleanup();
  return { words, tabs, actions };
}

test.each([320, 390, 1440])(
  'the printed page and cold start keep all Spaces tabs in place at %i px',
  async (width) => {
    const time = createHarnessClock();
    const viewport = { width, height: 844 };
    const printed = await home(() => <FreshLandingHome viewport={viewport} />);
    const cold = await home(() => (
      <TaskSession scope="content" collection={viewport}>
        <ColdSpacesShell
          clock={time.clock}
          timers={time.timers}
          frame={createTimerAnimationFramePort(time.clock, time.timers)}
          onUsable={() => undefined}
          onIntent={() => undefined}
        />
      </TaskSession>
    ));
    expect(printed.words).toHaveLength(1);
    expect(printed.tabs[0]?.label).toMatch(/^Active/);
    expect(printed.tabs[0]?.id).toBe(Handles.spacesActiveTab);
    expect(printed.tabs.slice(1)).toEqual([
      { label: 'Games', id: Handles.spacesGamesTab },
      { label: 'Discover', id: Handles.spacesDiscoverTab },
    ]);
    expect(printed.actions.map(({ label, id }) => ({ label, id }))).toEqual([
      { label: 'Play now', id: Handles.playNow },
    ]);
    expect(cold).toEqual(printed);
  }
);

test('the latest filter selected before the lobby opens wins', async () => {
  const intent = await mountCold();
  fireEvent.click(screen.getByTestId(Handles.spacesGamesTab));
  fireEvent.click(screen.getByTestId(Handles.spacesDiscoverTab));
  fireEvent.click(screen.getByTestId(Handles.spacesActiveTab));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'active' });
  fireEvent.click(screen.getByTestId(Handles.spacesDiscoverTab));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'discover' });
});

test('cold actions target the same control after replacement', () => {
  expect(coldActionTarget({ kind: 'start-space' })).toBe(Handles.spaceStart);
  expect(coldActionTarget(coldPlayNow)).toBe(Handles.playNow);
  expect(coldActionTarget({ kind: 'account-menu' })).toBe(
    Handles.statusCurrentUser
  );
  expect(coldActionTarget({ kind: 'games' })).toBe(Handles.spacesGamesTab);
  expect(coldActionTarget({ kind: 'discover' })).toBe(
    Handles.spacesDiscoverTab
  );
  expect(coldActionTarget({ kind: 'active' })).toBe(Handles.spacesActiveTab);
  expect(
    coldActionTarget({
      kind: 'tab',
      href: '/search',
      target: Handles.tabSearch,
    })
  ).toBe(Handles.tabSearch);
  expect(coldActionTarget(coldSpacesTab)).toBe(Handles.tabSpaces);
});

async function mountCold(reducedMotion?: boolean, width = 390) {
  const time = createHarnessClock();
  const intent = mock();
  renderWithI18n(() => (
    <TaskSession scope="content" collection={{ width, height: 844 }}>
      <ColdSpacesShell
        reducedMotion={reducedMotion}
        clock={time.clock}
        timers={time.timers}
        frame={createTimerAnimationFramePort(time.clock, time.timers)}
        onUsable={() => undefined}
        onIntent={intent}
      />
    </TaskSession>
  ));
  await screen.findByTestId(Handles.tabSpaces);
  return intent;
}

test('the opening screen follows device motion changes unless given an override', async () => {
  const original = window.matchMedia;
  const query = '(prefers-reduced-motion: reduce)';
  const preference = window.matchMedia(query);
  let reduced = true;
  Object.defineProperty(preference, 'matches', { get: () => reduced });
  window.matchMedia = (value) =>
    value === query ? preference : original.call(window, value);
  const host = () =>
    screen
      .getByTestId(Handles.spacesActiveTab)
      .closest('[data-component="ThemeProvider"]');
  try {
    await mountCold();
    expect(host()).toHaveAttribute('data-reduced-motion', 'true');
    reduced = false;
    preference.dispatchEvent(new Event('change'));
    flush();
    expect(host()).not.toHaveAttribute('data-reduced-motion');
    cleanup();
    await mountCold(true);
    expect(host()).toHaveAttribute('data-reduced-motion', 'true');
    cleanup();
    reduced = true;
    await mountCold(false);
    expect(host()).not.toHaveAttribute('data-reduced-motion');
  } finally {
    window.matchMedia = original;
  }
});

function mountLobby(width = 390) {
  const choose = mock();
  renderWithI18n(() => (
    <FreshLandingShell
      subs={APP_SUB_CLIENTS}
      viewport={{ width, height: 844 }}
      home={() => (
        <SpacesScreenView
          status="ready"
          hostedCount={0}
          spaces={[]}
          showDiscover
          renderGames={() => 'Games panel'}
          onFilterChange={choose}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
          onPlayNow={() => undefined}
        />
      )}
    />
  ));
  return choose;
}

test.each([
  [390, Handles.spacesActiveTab],
  [390, Handles.spaceStart],
  [1440, Handles.spacesActiveTab],
  [1440, Handles.spaceStart],
] as const)(
  'at %i px tabbing to %s before startup finishes preserves focus without a press',
  async (width, id) => {
    const intent = await mountCold(undefined, width);
    const current = screen.getByTestId(id);
    current.focus();
    expect(intent).not.toHaveBeenCalled();
    expect(coldFocusTarget(document)).toBe(id);
    const replay = prepareColdAction(null, current);
    cleanup();
    const choose = mountLobby(width);
    const replacement = screen.getByTestId(id);
    const click = mock();
    replacement.addEventListener('click', click);
    replay(replacement);
    flush();
    expect(document.activeElement).toBe(replacement);
    expect(click).not.toHaveBeenCalled();
    expect(choose).not.toHaveBeenCalled();
  }
);

function expectBrowsingTab(tab: HTMLElement) {
  expect(screen.getByRole('tab', { selected: true })).toBe(tab);
  const panel = screen.getByRole('tabpanel');
  expect(tab).toHaveAttribute('aria-controls', panel.id);
  expect(panel).toHaveAttribute('aria-labelledby', tab.id);
  expect(screen.queryByRole('button', { name: 'New space' })).toBeNull();
  expect(document.querySelector('[data-component="ScreenFooter"]')).toBeNull();
}

test.each([
  [320, 'games', 'ArrowRight', Handles.spacesGamesTab],
  [1440, 'games', 'ArrowRight', Handles.spacesGamesTab],
  [390, 'discover', 'End', Handles.spacesDiscoverTab],
  [1440, 'discover', 'End', Handles.spacesDiscoverTab],
] as const)(
  'at %i px selecting %s preserves navigation focus and leaves creation on Active',
  async (width, kind, key, id) => {
    const intent = await mountCold(undefined, width);
    const active = screen.getByTestId(Handles.spacesActiveTab);
    active.focus();
    fireEvent.keyDown(active, { key });
    const current = screen.getByTestId(id);
    expect(document.activeElement).toBe(current);
    expectBrowsingTab(current);
    screen.getByTestId(Handles.tabSpaces).focus();
    expect(intent).toHaveBeenLastCalledWith({ kind });
    const replay = prepareColdAction({ kind }, current);
    cleanup();
    const choose = mountLobby(width);
    const navigation = screen.getByTestId(Handles.tabSpaces);
    const click = mock();
    navigation.addEventListener('click', click);
    const tab = screen.getByTestId(id);
    replay(tab);
    flush();
    expect(choose).toHaveBeenCalledTimes(1);
    expect(choose).toHaveBeenCalledWith(kind);
    expectBrowsingTab(tab);
    expect(document.activeElement).toBe(navigation);
    expect(click).not.toHaveBeenCalled();
    tab.focus();
    fireEvent.keyDown(tab, { key: 'Home' });
    expect(document.activeElement).toBe(
      screen.getByTestId(Handles.spacesActiveTab)
    );
    expect(screen.getByRole('button', { name: 'New space' })).toBeVisible();
  }
);

test.each([
  ['active', ['ArrowRight', 'ArrowLeft'], Handles.spacesActiveTab],
  ['games', ['ArrowRight'], Handles.spacesGamesTab],
  ['discover', ['ArrowLeft'], Handles.spacesDiscoverTab],
] as const)(
  'keyboard focus survives the handoff to %s',
  async (kind, keys, id) => {
    const intent = await mountCold();
    screen.getByTestId(Handles.spacesActiveTab).focus();
    for (const key of keys) {
      const focused = screen.getByRole('tab', { selected: true });
      expect(document.activeElement).toBe(focused);
      fireEvent.keyDown(focused, { key });
    }
    const current = screen.getByTestId(id);
    expect(document.activeElement).toBe(current);
    expect(intent).toHaveBeenLastCalledWith({ kind });
    const replay = prepareColdAction({ kind }, current);
    cleanup();
    const choose = mountLobby();
    const replacement = screen.getByTestId(id);
    const click = mock();
    replacement.addEventListener('click', click);
    replay(replacement);
    flush();
    expect(document.activeElement).toBe(replacement);
    expect(replacement).toHaveAttribute('aria-selected', 'true');
    expect(click).toHaveBeenCalledTimes(kind === 'active' ? 0 : 1);
    if (kind === 'active') expect(choose).not.toHaveBeenCalled();
    else expect(choose).toHaveBeenCalledWith(kind);
  }
);

test.each([
  ['games', Handles.spacesGamesTab],
  ['discover', Handles.spacesDiscoverTab],
] as const)(
  'a late %s replay leaves a newer keyboard selection alone',
  async (kind, id) => {
    await mountCold();
    const current = screen.getByTestId(id);
    current.focus();
    current.click();
    const replay = prepareColdAction({ kind }, current);
    cleanup();
    const choose = mountLobby();
    const active = screen.getByTestId(Handles.spacesActiveTab);
    active.focus();
    replay(screen.getByTestId(id));
    flush();
    expect(document.activeElement).toBe(active);
    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(choose).not.toHaveBeenCalled();
  }
);

test('a first tap on Games gives feedback and opens just the live Games panel once', async () => {
  const intent = await mountCold();
  const tab = screen.getByRole('tab', { name: 'Games' });
  fireEvent.click(tab);
  expect(intent).toHaveBeenCalledTimes(1);
  expect(intent).toHaveBeenCalledWith({ kind: 'games' });
  expect(screen.getByRole('status')).toHaveTextContent('Loading games…');
  expect(screen.queryByTestId(Handles.playNow)).toBeNull();
  expect(screen.queryByTestId('browse-games')).toBeNull();
  const replay = prepareColdAction({ kind: 'games' }, tab);
  cleanup();
  const choose = mountLobby();
  expect(screen.queryByText('Games panel')).toBeNull();
  replay(screen.getByTestId(Handles.spacesGamesTab));
  flush();
  expect(choose).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenCalledWith('games');
  expect(screen.getByRole('tabpanel')).toHaveTextContent('Games panel');
});

test('reselecting Spaces during startup leaves history alone and other tabs still open', async () => {
  const intent = await mountCold();
  fireEvent.click(screen.getByTestId(Handles.tabSpaces));
  expect(intent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId(Handles.tabSearch));
  expect(intent).toHaveBeenCalledWith({
    kind: 'tab',
    href: '/search',
    target: Handles.tabSearch,
  });
});

test.each([
  ['/search', Handles.tabSearch],
  ['/notifications', Handles.tabNotifications],
  ['/profile', Handles.tabProfile],
] as const)(
  'a tap on the tab for %s that comes after the app opened elsewhere presses it there once',
  async (href, id) => {
    const intent = await mountCold();
    const current = screen.getByTestId(id);
    fireEvent.click(current);
    const pressed = { kind: 'tab', href, target: id } as const;
    expect(intent).toHaveBeenLastCalledWith(pressed);
    const replay = prepareColdAction(pressed, current);
    cleanup();
    renderWithI18n(() => (
      <FreshLandingHome viewport={{ width: 390, height: 844 }} />
    ));
    const replacement = await screen.findByTestId(coldActionTarget(pressed));
    const click = mock();
    replacement.addEventListener('click', click);
    replay(replacement);
    expect(click).toHaveBeenCalledTimes(1);
  }
);

test('the first screen follows the colours of the document and leaves them to the app', async () => {
  const page = document.documentElement;
  const before = page.getAttribute('data-theme');
  page.setAttribute('data-theme', 'light');
  try {
    await mountCold();
    page.setAttribute('data-theme', 'dark');
    cleanup();
    expect(page.getAttribute('data-theme')).toBe('dark');
  } finally {
    if (before === null) page.removeAttribute('data-theme');
    else page.setAttribute('data-theme', before);
  }
});

test.each([
  [{ kind: 'start-space' }, Handles.spaceStart],
  [{ kind: 'play', href: PLAY_PATH }, Handles.playNow],
  [{ kind: 'account-menu' }, Handles.statusCurrentUser],
] as const)(
  'an explicit %o press still activates the replacement once',
  async (pressed, id) => {
    const intent = await mountCold();
    const current = screen.getByTestId(id);
    current.focus();
    fireEvent.click(current);
    expect(intent).toHaveBeenLastCalledWith(pressed);
    const replay = prepareColdAction(pressed, current);
    cleanup();
    renderWithI18n(() => (
      <FreshLandingHome viewport={{ width: 390, height: 844 }} />
    ));
    const replacement = await screen.findByTestId(id);
    const click = mock();
    replacement.addEventListener('click', click);
    replay(replacement);
    expect(click).toHaveBeenCalledTimes(1);
  }
);

test('Discover gives feedback while opening and Active supersedes the pending selection', async () => {
  const intent = await mountCold();
  fireEvent.click(screen.getByRole('tab', { name: 'Discover' }));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'discover' });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Looking for spaces you can join…'
  );
  expect(screen.queryByText('No spaces yet')).toBeNull();
  expect(screen.queryByTestId(Handles.playNow)).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Active/ }));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'active' });
  expect(screen.getByText('No spaces yet')).toBeVisible();
  expect(screen.getByRole('button', { name: 'New space' })).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
});
