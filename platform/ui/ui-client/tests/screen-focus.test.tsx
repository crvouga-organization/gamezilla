import { expect, spyOn, test } from 'bun:test';
import {
  KeepAlivePane,
  ScreenFocusProvider,
  useScreenFocus,
} from '@platform/ui-client/screen-focus';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

function Screen(props: { id: string }): JSX.Element {
  const [root, setRoot] = createSignal<HTMLDivElement>();
  useScreenFocus(root, () => props.id);
  return (
    <div ref={setRoot} data-testid={props.id}>
      <h1>{props.id}</h1>
    </div>
  );
}

function mount() {
  const [home, setHome] = createSignal(true);
  const view = render(() => (
    <ScreenFocusProvider>
      <button type="button" data-testid="tab">
        Tab
      </button>
      <KeepAlivePane active={home} paneId="home">
        <Screen id="home" />
      </KeepAlivePane>
      <KeepAlivePane active={() => !home()} paneId="away">
        <Screen id="away" />
      </KeepAlivePane>
    </ScreenFocusProvider>
  ));
  const root = view.getByTestId('home');
  const back = document.createElement('button');
  view.getByTestId('away').append(back);
  function button() {
    const control = document.createElement('button');
    root.append(control);
    return control;
  }
  async function go(to: 'home' | 'away') {
    setHome(to === 'home');
    flush();
    await Promise.resolve();
  }
  return { root, button, go, tab: view.getByTestId('tab'), back };
}

test('saving and restoring an early control limits ancestor checks to its position', async () => {
  const { root, button, go } = mount();
  button();
  const target = button();
  const next = button();
  for (let index = 0; index < 127; index++) button();
  const lookup = spyOn(root, 'closest');
  const measure = spyOn(Element.prototype, 'getBoundingClientRect');
  const style = spyOn(window, 'getComputedStyle');
  const visits = () =>
    lookup.mock.calls.filter(([selector]) => selector === 'fieldset[disabled]')
      .length;
  try {
    target.focus();
    expect(visits()).toBe(0);
    await go('away');
    expect(document.activeElement?.textContent).toBe('away');
    expect(visits()).toBe(2);
    await go('home');
    expect(document.activeElement).toBe(target);
    expect(visits()).toBe(3);
    await go('away');
    expect(visits()).toBe(3);
    target.remove();
    await go('home');
    expect(document.activeElement).toBe(next);
    expect(visits()).toBe(5);
    expect(measure).not.toHaveBeenCalled();
    expect(style).not.toHaveBeenCalled();
  } finally {
    lookup.mockRestore();
    measure.mockRestore();
    style.mockRestore();
  }
});

test('a control removed before navigation needs no search for its old index', async () => {
  const { root, button, go } = mount();
  const target = button();
  target.focus();
  target.remove();
  const search = spyOn(root, 'querySelectorAll');
  try {
    await go('away');
    await go('home');
    expect(document.activeElement?.textContent).toBe('home');
    expect(search).not.toHaveBeenCalled();
  } finally {
    search.mockRestore();
  }
});

test('a screen slot moved into the new layout before cleanup keeps its original tab', async () => {
  const [root, setRoot] = createSignal<HTMLElement>();
  function ResponsiveScreen() {
    useScreenFocus(root, () => 'profile');
    return (
      <>
        <div ref={setRoot} data-testid="compact">
          <h1>Profile</h1>
          <button type="button" role="tab">
            Stats
          </button>
        </div>
        <div data-testid="wide">
          <h1>Profile</h1>
        </div>
      </>
    );
  }
  const view = render(() => (
    <ScreenFocusProvider>
      <ResponsiveScreen />
    </ScreenFocusProvider>
  ));
  const tab = view.getByRole('tab');
  const wide = view.getByTestId('wide');
  tab.focus();
  tab.blur();
  wide.append(tab);
  setRoot(wide);
  flush();
  await Promise.resolve();
  expect(document.activeElement).toBe(tab);
});

test('a lasting tab keeps the keyboard while the screen remembers its last control', async () => {
  const { button, go, tab, back } = mount();
  const target = button();
  target.focus();
  tab.focus();
  await go('away');
  expect(document.activeElement).toBe(tab);
  back.focus();
  await go('home');
  expect(document.activeElement).toBe(target);
});

test('a named setting keeps its identity when the new layout has fewer stops before it', async () => {
  const { button, go } = mount();
  const back = button();
  const setting = button();
  setting.setAttribute('role', 'switch');
  setting.setAttribute('aria-label', 'Discoverable in search');
  setting.focus();
  await go('away');
  back.remove();
  setting.remove();
  const replacement = button();
  replacement.setAttribute('role', 'switch');
  replacement.setAttribute('aria-label', 'Discoverable in search');
  const next = button();
  next.setAttribute('aria-label', 'Profile details');
  await go('home');
  expect(document.activeElement).toBe(replacement);
  await go('away');
  replacement.remove();
  await go('home');
  expect(document.activeElement).toBe(next);
});

test('a roving tab focused before selection survives a wider layout with different stops', async () => {
  const { button, go } = mount();
  const back = button();
  const all = button();
  all.setAttribute('role', 'tab');
  const archived = button();
  archived.setAttribute('role', 'tab');
  archived.textContent = 'Archived';
  archived.tabIndex = -1;
  all.focus();
  archived.focus();
  all.tabIndex = -1;
  archived.tabIndex = 0;
  await go('away');
  back.remove();
  all.remove();
  archived.remove();
  const replacement = button();
  replacement.setAttribute('role', 'tab');
  replacement.textContent = 'Archived';
  button();
  await go('home');
  expect(document.activeElement).toBe(replacement);
});

test('repeated labels do not redirect the keyboard to an arbitrary row', async () => {
  const { button, go } = mount();
  const previous = button();
  previous.setAttribute('aria-label', 'Retry');
  previous.focus();
  await go('away');
  previous.remove();
  const samePlace = button();
  button().setAttribute('aria-label', 'Retry');
  button().setAttribute('aria-label', 'Retry');
  await go('home');
  expect(document.activeElement).toBe(samePlace);
});

test('disabled targets fall back by keyboard order, including later positive tab indexes', async () => {
  const { button, go } = mount();
  const target = button();
  const next = button();
  const positive = button();
  positive.tabIndex = 2;
  target.focus();
  await go('away');
  target.disabled = true;
  positive.remove();
  const replacement = button();
  await go('home');
  expect(document.activeElement).toBe(replacement);
  next.focus();
  await go('away');
  next.disabled = true;
  replacement.remove();
  await go('home');
  expect(document.activeElement?.textContent).toBe('home');
});

test('equal positive tab indexes keep DOM order ahead of ordinary controls', async () => {
  const { root, button, go } = mount();
  root.tabIndex = 2;
  button();
  const target = button();
  target.tabIndex = 2;
  const first = button();
  first.tabIndex = 1;
  const next = button();
  next.tabIndex = 2;
  target.focus();
  await go('away');
  target.remove();
  await go('home');
  expect(document.activeElement).toBe(next);
});

test('fallback skips hidden and inert branches and disabled fieldsets', async () => {
  const { root, button, go } = mount();
  const target = button();
  target.focus();
  await go('away');
  const hidden = document.createElement('div');
  hidden.hidden = true;
  hidden.append(target);
  const inert = document.createElement('div');
  inert.setAttribute('inert', '');
  const priority = button();
  priority.tabIndex = 1;
  inert.append(priority, button());
  const disabled = document.createElement('fieldset');
  disabled.disabled = true;
  disabled.append(button());
  root.append(hidden, inert, disabled);
  const next = button();
  await go('home');
  expect(document.activeElement).toBe(next);
});
