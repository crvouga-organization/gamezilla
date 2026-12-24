import { describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppFrame } from '@platform/ui-client/app-frame';
import { moveFocus } from '@platform/ui-client/move-focus';
import { ScreenBase } from '@platform/ui-client/screen-base';
import { screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { renderUi } from './render';

const COMPACT = { width: 390, height: 800 };
const HOSTS_CSS = join(
  import.meta.dirname,
  '../../../../platform/ui/ui-client/src/hosts.css'
);

type At = 'a' | 'b';

function Screen(props: { id: At; controls: readonly string[] }): JSX.Element {
  return (
    <ScreenBase
      screenId={props.id}
      breadcrumbs={[{ name: `Screen ${props.id}` }]}
      content={() => (
        <div class="box">
          <For each={props.controls}>
            {(label) => <button type="button">{label}</button>}
          </For>
        </div>
      )}
    />
  );
}

function mount(framed = true): (at: At) => Promise<void> {
  const [at, setAt] = createSignal<At>('a');
  const screens = (): JSX.Element => (
    <>
      <button type="button">Tab bar</button>
      <Show
        when={at() === 'a'}
        fallback={<Screen id="b" controls={['B1', 'B2']} />}
      >
        <Screen id="a" controls={['A1', 'A2']} />
      </Show>
    </>
  );
  renderUi(
    () => (framed ? <AppFrame>{screens()}</AppFrame> : screens()),
    COMPACT
  );
  return async (next) => {
    setAt(next);
    await Promise.resolve();
  };
}

function focus(name: string): void {
  screen.getByRole('button', { name }).focus();
}

function keyboardOn(): string {
  const active = document.activeElement;
  if (active === null || active === document.body) return 'nothing';
  return `${active.tagName.toLowerCase()} ${active.textContent}`;
}

test('moving to a title and returning to a remounted screen both skip the universal focus walk', async () => {
  const go = mount();
  focus('A2');
  const query = spyOn(Element.prototype, 'querySelectorAll');
  const walks = () =>
    query.mock.calls.filter(([selector]) => selector === '*').length;
  try {
    await go('b');
    expect(keyboardOn()).toBe('h1 Screen b');
    expect(walks()).toBe(0);
    await go('a');
    expect(keyboardOn()).toBe('button A2');
    expect(walks()).toBe(0);
    await go('b');
    await go('a');
    expect(keyboardOn()).toBe('button A2');
    expect(walks()).toBe(0);
  } finally {
    query.mockRestore();
  }
});

describe('screen focus', () => {
  test('the first screen leaves the keyboard alone', () => {
    mount();
    expect(keyboardOn()).toBe('nothing');
  });

  // regression: a11y-focus-lost-on-navigation
  test("a screen replacing the keyboard's screen takes it on its title", async () => {
    const go = mount();
    focus('A2');
    await go('b');
    expect(keyboardOn()).toBe('h1 Screen b');
  });

  test('the title that takes the keyboard draws no focus ring', async () => {
    const go = mount();
    focus('A2');
    await go('b');
    const title = document.activeElement;
    expect(title?.classList.contains('screenFocusTarget')).toBe(true);
    const css = readFileSync(HOSTS_CSS, 'utf8');
    expect(css).toMatch(/\.screenFocusTarget:focus\s*\{\s*outline: none;/);
  });

  test('coming back puts the keyboard on the control it left from', async () => {
    const go = mount();
    focus('A2');
    await go('b');
    focus('B1');
    await go('a');
    expect(keyboardOn()).toBe('button A2');
  });

  test('a change that leaves the keyboard on lasting chrome does not move it', async () => {
    const go = mount();
    focus('Tab bar');
    await go('b');
    expect(keyboardOn()).toBe('button Tab bar');
  });

  test('outside an AppFrame, screens manage no focus', async () => {
    const go = mount(false);
    focus('A2');
    await go('b');
    expect(keyboardOn()).toBe('nothing');
  });
});

test('moveFocus skips redundant focus calls on already-focused and hidden or inert elements', () => {
  renderUi(() => (
    <div>
      <button type="button" data-testid="visible-btn">
        Visible
      </button>
      <div hidden>
        <button type="button" data-testid="hidden-btn">
          Hidden
        </button>
      </div>
      <div inert>
        <button type="button" data-testid="inert-btn">
          Inert
        </button>
      </div>
    </div>
  ));
  const visible = screen.getByTestId('visible-btn');
  const hidden = screen.getByTestId('hidden-btn');
  const inert = screen.getByTestId('inert-btn');

  visible.focus();
  const visibleSpy = spyOn(visible, 'focus');
  const hiddenSpy = spyOn(hidden, 'focus');
  const inertSpy = spyOn(inert, 'focus');
  try {
    moveFocus(visible, { preventScroll: true });
    moveFocus(hidden, { preventScroll: true });
    moveFocus(inert, { preventScroll: true });
    expect(visibleSpy).not.toHaveBeenCalled();
    expect(hiddenSpy).not.toHaveBeenCalled();
    expect(inertSpy).not.toHaveBeenCalled();
  } finally {
    visibleSpy.mockRestore();
    hiddenSpy.mockRestore();
    inertSpy.mockRestore();
  }
});

test('ScreenFocusProvider defers focus handover until afterPaint when synchronized with paint', async () => {
  const harness = createHarnessClock();
  const frames = new Map<number, (at: number) => void>();
  let nextId = 0;
  let beforePostPaint = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (cb) => {
      nextId += 1;
      frames.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      frames.delete(id);
    },
    beforePostPaint: () => {
      beforePostPaint += 1;
    },
  };
  const [at, setAt] = createSignal<At>('a');
  renderUi(
    () => (
      <ClockProvider
        clock={harness.clock}
        timers={harness.timers}
        frame={frame}
      >
        <AppFrame>
          <Show
            when={at() === 'a'}
            fallback={<Screen id="b" controls={['B1', 'B2']} />}
          >
            <Screen id="a" controls={['A1', 'A2']} />
          </Show>
        </AppFrame>
      </ClockProvider>
    ),
    COMPACT
  );
  focus('A2');
  setAt('b');
  await Promise.resolve();
  expect(keyboardOn()).toBe('nothing');

  const queued = [...frames.values()];
  frames.clear();
  for (const cb of queued) cb(0);
  harness.clock.advance(0);
  expect(beforePostPaint).toBeGreaterThan(0);
  expect(keyboardOn()).toBe('h1 Screen b');
});
