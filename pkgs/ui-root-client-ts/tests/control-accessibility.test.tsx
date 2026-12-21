import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { FocusTrap } from '@pkgs/ui-root-client-ts/focus-trap';
import { FormField } from '@pkgs/ui-root-client-ts/form-field';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import { TextInput } from '@pkgs/ui-root-client-ts/text-input';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import {
  TOAST_DURATION_MS,
  ToastProvider,
  useToast,
} from '@pkgs/ui-root-client-ts/toaster';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

test('Tab stays in a busy dialog even when every action is unavailable', () => {
  const view = render(() => (
    <FocusTrap active label="Saving">
      <button type="button" disabled autofocus>
        Save
      </button>
    </FocusTrap>
  ));
  const dialog = view.getByRole('dialog');
  expect(document.activeElement).toBe(dialog);
  expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(false);
  expect(fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })).toBe(false);
});

test('dialog boundaries skip hidden groups and unselected radio stops', () => {
  const view = render(() => (
    <FocusTrap active label="Options">
      <div hidden>
        <button type="button">Hidden</button>
      </div>
      <button type="button">First</button>
      <button type="button">Last</button>
      <button type="button" tabindex={-1}>
        Unselected
      </button>
    </FocusTrap>
  ));
  const first = view.getByText('First');
  const last = view.getByText('Last');
  first.focus();
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
});

test('only an unhandled Enter outside composition submits a text field', () => {
  let edits = 0;
  const view = render(() => (
    <TextInput
      label="Name"
      value=""
      onChangeText={() => undefined}
      onKeyDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
      onSubmitEditing={() => {
        edits += 1;
      }}
    />
  ));
  const input = view.getByRole('textbox');
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(edits).toBe(0);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(edits).toBe(1);
  expect(view.getByText('Name').getAttribute('for')).toBe(input.id);
  expect(input.id).not.toBe('');
});

test('a single switch uses the enclosing field label and description', async () => {
  const view = render(() => (
    <FormField label="Hints" id="hints" help="Show possible moves">
      {() => <Switch value onValueChange={() => undefined} />}
    </FormField>
  ));
  await Promise.resolve();
  flush();
  const control = view.getByRole('switch', { name: 'Hints' });
  expect(control.id).toBe('hints');
  expect(control.getAttribute('aria-describedby')).toBe('hints-help');
});

test('a group keeps its help and clears its invalid state after correction', async () => {
  const [error, setError] = createSignal<string | undefined>('Choose a clock');
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 320, height: 480 }}>
      <FormField
        group
        label="Clock"
        id="clock"
        help="Minutes per player"
        error={error()}
      >
        {() => (
          <ChipGroup
            options={[{ key: 'fast', label: 'Five' }]}
            selected="fast"
            onSelect={() => undefined}
          />
        )}
      </FormField>
    </ThemeProvider>
  ));
  await Promise.resolve();
  flush();
  const group = view.getByRole('radiogroup', { name: 'Clock' });
  expect(group.getAttribute('aria-describedby')).toBe('clock-help clock-error');
  expect(group.getAttribute('aria-invalid')).toBe('true');
  setError(undefined);
  flush();
  await Promise.resolve();
  flush();
  expect(group.getAttribute('aria-describedby')).toBe('clock-help');
  expect(group.getAttribute('aria-invalid')).not.toBe('true');
});

test('a pending button with a blank progress label still has its action name', () => {
  renderWithI18n(() => <Button title="Save" loading loadingLabel=" " />);
  expect(
    screen.getByRole('button', { name: 'Save' }).getAttribute('aria-busy')
  ).toBe('true');
});

test('a portaled toast respects reduced motion and waits while focus or hover is inside', () => {
  const { clock, timers } = createHarnessClock();
  function Trigger() {
    const toast = useToast();
    return <Button title="Save" onClick={() => toast.success('Saved')} />;
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider reducedMotion fixedLayout={{ width: 320, height: 480 }}>
        <ToastProvider>
          <Trigger />
        </ToastProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByText('Save'));
  const toast = screen.getByTestId('toast');
  const close = screen.getByRole('button', { name: 'Dismiss' });
  fireEvent.pointerEnter(toast.parentElement ?? toast, {
    pointerType: 'mouse',
  });
  clock.advance(TOAST_DURATION_MS);
  flush();
  expect(toast.isConnected).toBe(true);
  close.focus();
  fireEvent.pointerLeave(toast.parentElement ?? toast);
  clock.advance(TOAST_DURATION_MS);
  flush();
  expect(toast.isConnected).toBe(true);
  expect(toast.closest('[data-reduced-motion="true"]')).not.toBeNull();
  close.blur();
  clock.advance(TOAST_DURATION_MS);
  flush();
  expect(screen.queryByTestId('toast')).toBeNull();
});
