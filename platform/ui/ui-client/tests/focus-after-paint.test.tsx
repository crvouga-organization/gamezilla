import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { FocusTrap } from '@platform/ui-client/focus-trap';
import { moveFocus } from '@platform/ui-client/move-focus';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

function hearWindowEventsAtDocument(): void {
  spyOn(window, 'addEventListener').mockImplementation(
    document.addEventListener.bind(document)
  );
}

beforeEach(hearWindowEventsAtDocument);
afterEach(() => {
  cleanup();
  mock.restore();
});

function paintClock() {
  const harness = createHarnessClock();
  const frames = new Map<number, (at: number) => void>();
  let nextId = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (run) => {
      nextId += 1;
      frames.set(nextId, run);
      return nextId;
    },
    cancel: (id) => {
      frames.delete(id);
    },
  };
  const paint = (): void => {
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(0);
    harness.clock.advance(0);
    flush();
  };
  return { ...harness, frame, paint };
}

function mountDialog(
  options: {
    readonly body?: () => JSX.Element;
    readonly onEscape?: () => void;
  } = {}
) {
  const { clock, timers, frame, paint } = paintClock();
  const [open, setOpen] = createSignal(false);
  const [shown, setShown] = createSignal(true);
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <button type="button" data-testid="trigger">
        Open
      </button>
      <input data-testid="field" />
      <Show when={shown()}>
        <FocusTrap active={open()} onEscape={options.onEscape} label="Dialog">
          {options.body?.() ?? (
            <>
              <button type="button" data-testid="first">
                First
              </button>
              <button type="button" data-testid="last">
                Last
              </button>
            </>
          )}
        </FocusTrap>
      </Show>
    </ClockProvider>
  ));
  const change = (run: () => void): void => {
    run();
    flush();
  };
  const trigger = view.getByTestId('trigger');
  trigger.focus();
  return {
    view,
    paint,
    trigger,
    dialog: view.getByRole('dialog', { hidden: true }),
    open: () => change(() => setOpen(true)),
    close: () => change(() => setOpen(false)),
    remove: () => change(() => setShown(false)),
  };
}

function press(target: Element, key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test('opening and closing a dialog moves focus only after the change has painted', () => {
  const page = mountDialog();
  const focus = spyOn(HTMLElement.prototype, 'focus');
  try {
    page.open();
    expect(focus).toHaveBeenCalledTimes(0);
    page.paint();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(page.dialog);

    page.close();
    expect(focus).toHaveBeenCalledTimes(1);
    page.paint();
    expect(focus).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(page.trigger);
  } finally {
    focus.mockRestore();
  }
});

test('a dialog closed before its focus landed leaves the keyboard on the trigger', () => {
  const page = mountDialog();
  const focus = spyOn(HTMLElement.prototype, 'focus');
  try {
    page.open();
    page.close();
    page.paint();
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(page.trigger);
  } finally {
    focus.mockRestore();
  }
});

test('a field that asks for focus takes it at once so the phone keyboard opens', () => {
  const page = mountDialog({
    body: () => <input autofocus data-testid="name" />,
  });
  page.open();
  expect(document.activeElement).toBe(page.view.getByTestId('name'));
  page.paint();
  expect(document.activeElement).toBe(page.view.getByTestId('name'));
});

test('a button that asks for focus keeps it over the dialog itself', () => {
  const page = mountDialog({
    body: () => (
      <button type="button" autofocus data-testid="asked">
        Asked
      </button>
    ),
  });
  page.open();
  page.paint();
  expect(document.activeElement).toBe(page.view.getByTestId('asked'));
});

test("the person's own focus and a later move both win over a waiting one", () => {
  const page = mountDialog();
  const field = page.view.getByTestId('field');
  page.open();
  field.focus();
  page.paint();
  expect(document.activeElement).toBe(field);

  page.close();
  page.trigger.focus();
  page.open();
  moveFocus(page.view.getByTestId('last'));
  page.paint();
  expect(document.activeElement).toBe(page.view.getByTestId('last'));
});

test('returning to the window does not drop a waiting move', () => {
  const page = mountDialog();
  page.open();
  page.trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  page.paint();
  expect(document.activeElement).toBe(page.dialog);
});

test('a dialog that is hidden, inert or gone by paint time takes no focus', () => {
  for (const change of ['hidden', 'inert', 'gone'] as const) {
    const page = mountDialog();
    page.open();
    if (change === 'gone') page.remove();
    else page.dialog.setAttribute(change, '');
    page.paint();
    expect(document.activeElement).toBe(page.trigger);
    cleanup();
  }
});

test('Tab, Shift+Tab, Enter and Escape before paint act in the dialog, not the page beneath', () => {
  const beneath = mock();
  const onEscape = mock();
  const cases = [
    { key: 'Tab', shift: false, stops: true, on: 'first' },
    { key: 'Tab', shift: true, stops: true, on: 'last' },
    { key: 'Enter', shift: false, stops: false, on: undefined },
    { key: 'Escape', shift: false, stops: true, on: undefined },
  ] as const;
  for (const item of cases) {
    const page = mountDialog({ onEscape });
    page.trigger.addEventListener('keydown', beneath);
    const inside: string[] = [];
    page.dialog.addEventListener('keydown', (event) => inside.push(event.key));
    page.open();
    const event = press(page.trigger, item.key, item.shift);
    expect(event.defaultPrevented).toBe(item.stops);
    expect(inside).toEqual(item.key === 'Escape' ? [] : [item.key]);
    expect(document.activeElement).toBe(
      item.on === undefined ? page.dialog : page.view.getByTestId(item.on)
    );
    const landed = document.activeElement;
    page.paint();
    expect(document.activeElement).toBe(landed);
    cleanup();
  }
  expect(beneath).not.toHaveBeenCalled();
  expect(onEscape).toHaveBeenCalledTimes(1);
});

test('a second dialog opened before paint returns focus to where the first was sending it', () => {
  const { clock, timers, frame, paint } = paintClock();
  const [open, setOpen] = createSignal<'none' | 'one' | 'two'>('none');
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <button type="button" data-testid="trigger">
        Open
      </button>
      <FocusTrap active={open() !== 'none'} label="One">
        <p>One</p>
      </FocusTrap>
      <FocusTrap active={open() === 'two'} label="Two">
        <p>Two</p>
      </FocusTrap>
    </ClockProvider>
  ));
  view.getByTestId('trigger').focus();
  setOpen('one');
  flush();
  setOpen('two');
  flush();
  paint();
  expect(document.activeElement).toBe(
    view.getByRole('dialog', { name: 'Two' })
  );
  setOpen('one');
  flush();
  paint();
  expect(document.activeElement).toBe(
    view.getByRole('dialog', { name: 'One' })
  );
});
