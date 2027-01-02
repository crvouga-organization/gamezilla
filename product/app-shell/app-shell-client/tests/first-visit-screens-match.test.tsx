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
  'the printed page and cold start render the simple Spaces empty state at %i px',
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
    expect(printed.tabs).toEqual([]);
    expect(printed.actions).toEqual([]);
    expect(cold).toEqual(printed);
  }
);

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
      .getByTestId(Handles.spaceStart)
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
  renderWithI18n(() => (
    <FreshLandingShell
      subs={APP_SUB_CLIENTS}
      viewport={{ width, height: 844 }}
      home={() => (
        <SpacesScreenView
          status="ready"
          hostedCount={0}
          spaces={[]}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
        />
      )}
    />
  ));
}

test.each([
  [390, Handles.tabSpaces],
  [390, Handles.spaceStart],
  [1440, Handles.tabSpaces],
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
    mountLobby(width);
    const replacement = screen.getByTestId(id);
    const click = mock();
    replacement.addEventListener('click', click);
    replay(replacement);
    flush();
    expect(document.activeElement).toBe(replacement);
    expect(click).not.toHaveBeenCalled();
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
  [{ kind: 'start-space' }, Handles.spaceStart],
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
