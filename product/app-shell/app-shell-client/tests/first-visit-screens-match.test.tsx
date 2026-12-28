import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  ColdSpacesShell,
  coldActionTarget,
  coldFocusTarget,
  coldSpacesTab,
  prepareColdAction,
} from '@product/app-root-client/cold-spaces-shell';
import { createTimerAnimationFramePort } from '@product/app-root-client/in-memory-client-ports';
import { FreshLandingHome } from '@product/app-shell-client/fresh-landing-home';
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
  cleanup();
  return { words, tabs };
}

test.each([390, 1440])(
  'the printed page and cold start keep all three Spaces tabs in place at %i px',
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
      { label: 'Discover', id: Handles.spacesDiscoverTab },
      { label: 'Stopped', id: Handles.spacesStoppedTab },
    ]);
    expect(cold).toEqual(printed);
  }
);

test('the latest filter selected before the lobby opens wins', async () => {
  const intent = await mountCold();
  fireEvent.click(screen.getByTestId(Handles.spacesDiscoverTab));
  const stopped = screen.getByRole('tab', { name: 'Stopped' });
  fireEvent.click(stopped);
  expect(stopped).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading stopped spaces…'
  );
  expect(intent).toHaveBeenLastCalledWith({ kind: 'stopped' });
  fireEvent.click(screen.getByTestId(Handles.spacesDiscoverTab));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'discover' });
});

test('cold actions target the same control after replacement', () => {
  expect(coldActionTarget({ kind: 'start-space' })).toBe(Handles.spaceStart);
  expect(coldActionTarget({ kind: 'account-menu' })).toBe(
    Handles.statusCurrentUser
  );
  expect(coldActionTarget({ kind: 'discover' })).toBe(
    Handles.spacesDiscoverTab
  );
  expect(coldActionTarget({ kind: 'stopped' })).toBe(Handles.spacesStoppedTab);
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
  const time = createHarnessClock();
  const choose = mock();
  const viewport = { width, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="content"
        viewport={viewport}
        collection={viewport}
        destination={{
          push: () => undefined,
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <SpacesScreenView
          status="ready"
          hostedCount={0}
          spaces={[]}
          showDiscover
          showStopped
          onFilterChange={choose}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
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

test.each([390, 1440])(
  'selecting Discover then tabbing to New space preserves both at %i px',
  async (width) => {
    const intent = await mountCold(undefined, width);
    const active = screen.getByTestId(Handles.spacesActiveTab);
    active.focus();
    fireEvent.keyDown(active, { key: 'ArrowRight' });
    screen.getByTestId(Handles.spaceStart).focus();
    expect(intent).toHaveBeenLastCalledWith({ kind: 'discover' });
    const replay = prepareColdAction(
      { kind: 'discover' },
      screen.getByTestId(Handles.spacesDiscoverTab)
    );
    cleanup();
    const choose = mountLobby(width);
    const create = screen.getByTestId(Handles.spaceStart);
    const click = mock();
    create.addEventListener('click', click);
    const discover = screen.getByTestId(Handles.spacesDiscoverTab);
    replay(discover);
    flush();
    expect(choose).toHaveBeenCalledTimes(1);
    expect(choose).toHaveBeenCalledWith('discover');
    expect(discover).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(create);
    expect(click).not.toHaveBeenCalled();
  }
);

test.each([
  ['active', ['ArrowRight', 'ArrowLeft'], Handles.spacesActiveTab],
  ['discover', ['ArrowRight'], Handles.spacesDiscoverTab],
  ['stopped', ['ArrowRight', 'ArrowRight'], Handles.spacesStoppedTab],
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

test.each(['discover', 'stopped'] as const)(
  'a late %s replay leaves a newer keyboard selection alone',
  async (kind) => {
    await mountCold();
    const id =
      kind === 'discover'
        ? Handles.spacesDiscoverTab
        : Handles.spacesStoppedTab;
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
  ['start-space', Handles.spaceStart],
  ['account-menu', Handles.statusCurrentUser],
] as const)(
  'an explicit %s press still activates the replacement once',
  async (kind, id) => {
    const intent = await mountCold();
    const current = screen.getByTestId(id);
    current.focus();
    fireEvent.click(current);
    expect(intent).toHaveBeenLastCalledWith({ kind });
    const replay = prepareColdAction({ kind }, current);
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
  fireEvent.click(screen.getByRole('tab', { name: /Active/ }));
  expect(intent).toHaveBeenLastCalledWith({ kind: 'active' });
  expect(screen.getByText('No spaces yet')).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
});
