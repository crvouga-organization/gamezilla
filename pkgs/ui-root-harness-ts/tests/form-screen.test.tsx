import { expect, test } from 'bun:test';
import { Trans } from '@pkgs/lingui-solid-client-ts/runtime';
import { FormScreen } from '@pkgs/ui-root-client-ts/form-screen';
import { SCREEN_MAX_WIDTH } from '@pkgs/ui-root-client-ts/screen-base-types';
import { TextInput } from '@pkgs/ui-root-client-ts/text-input';
import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, flush, Show } from 'solid-js';
import { renderUi } from './render';

// regression: ui-form-actions-provider-context
test('translated actions retain their provider while saving, retrying and cancelling', async () => {
  const user = userEvent.setup();
  let saves = 0;
  let cancellations = 0;
  const view = renderUi(() => (
    <FormScreen
      screenId="translated-editor"
      breadcrumbs={[{ name: 'Editor' }]}
      submit={{
        label: <Trans id="save" message="Save" />,
        errorLabel: "Couldn't save",
        successLabel: 'Saved',
        operation: (): Promise<void> => {
          saves += 1;
          return saves === 1
            ? Promise.reject(new Error('Save refused'))
            : Promise.resolve();
        },
      }}
      cancel={{
        label: <Trans id="cancel" message="Cancel" />,
        onClick: () => {
          cancellations += 1;
        },
      }}
    >
      <input aria-label="Name" />
    </FormScreen>
  ));
  await user.click(view.getByRole('button', { name: 'Save' }));
  expect(saves).toBe(1);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save");
  expect(screen.queryByTestId('toast')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(saves).toBe(2);
  expect(screen.getByTestId('toast').textContent).toBe('Saved');
  await user.click(view.getByRole('button', { name: 'Cancel' }));
  expect(cancellations).toBe(1);
});

test('Enter submits a valid editor and preserves the draft after a failed save and retry', async () => {
  const user = userEvent.setup();
  const [name, setName] = createSignal('');
  let attempts = 0;
  const view = renderUi(() => (
    <FormScreen
      screenId="keyboard-editor"
      breadcrumbs={[{ name: 'Editor' }]}
      submit={{
        label: <Show when={true}>Save</Show>,
        errorLabel: "Couldn't save",
        successLabel: 'Saved',
        operation: (): Promise<void> => {
          attempts += 1;
          return attempts === 1
            ? Promise.reject(new Error('Save refused'))
            : Promise.resolve();
        },
      }}
    >
      <TextInput label="Name" value={name()} onChangeText={setName} required />
    </FormScreen>
  ));
  const input = view.getByRole<HTMLInputElement>('textbox');
  await user.type(input, 'Robin{Enter}');
  expect(attempts).toBe(1);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save");
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(input.value).toBe('Robin');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(attempts).toBe(2);
  expect(screen.getByTestId('toast').textContent).toBe('Saved');
  expect(view.queryAllByRole('button', { name: 'Saved' }).length).toBe(0);
  expect(view.getByRole('textbox')).toBe(input);
});

test('native validity and a disabled save action guard programmatic submissions', async () => {
  const [disabled, setDisabled] = createSignal(false);
  let calls = 0;
  const view = renderUi(() => (
    <FormScreen
      screenId="validation"
      breadcrumbs={[{ name: 'Editor' }]}
      submit={{
        label: 'Save',
        get disabled() {
          return disabled();
        },
        operation: (): Promise<void> => {
          calls += 1;
          return Promise.resolve();
        },
      }}
    >
      <input aria-label="Required" required />
    </FormScreen>
  ));
  const input = view.getByRole<HTMLInputElement>('textbox');
  const form = input.form;
  if (form === null) throw new Error('Missing form');
  fireEvent.submit(form);
  expect(calls).toBe(0);
  fireEvent.input(input, { target: { value: 'Ready' } });
  setDisabled(true);
  flush();
  fireEvent.submit(form);
  expect(calls).toBe(0);
  setDisabled(false);
  flush();
  fireEvent.submit(form);
  await Promise.resolve();
  expect(calls).toBe(1);
});

test('a short desktop editor keeps its field and save actions at the reading measure', () => {
  const view = renderUi(
    () => (
      <FormScreen
        screenId="short-editor"
        breadcrumbs={[{ name: 'Username' }]}
        width="prose"
        submit={{ label: 'Save', operation: () => Promise.resolve() }}
      >
        <TextInput
          value="Avery"
          label="Username"
          onChangeText={() => undefined}
        />
      </FormScreen>
    ),
    { width: 1440 }
  );
  for (const part of [
    view.getByRole('textbox'),
    view.getByRole('button', { name: 'Save' }),
  ]) {
    expect(
      part.closest<HTMLElement>('[data-component="ScreenColumn"]')?.style
        .maxWidth
    ).toBe(SCREEN_MAX_WIDTH.prose);
  }
});

test('a queued change with field feedback never announces a successful save', async () => {
  const user = userEvent.setup();
  const [error, setError] = createSignal<string | undefined>();
  renderUi(() => (
    <FormScreen
      screenId="queued"
      breadcrumbs={[{ name: 'Account' }]}
      submit={{
        label: 'Save',
        successLabel: 'Saved',
        operation: () => Promise.resolve('handled' as const),
      }}
    >
      <TextInput
        label="Username"
        value="avery"
        onChangeText={() => undefined}
        error={error()}
      />
    </FormScreen>
  ));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.queryByTestId('toast')).toBeNull();
  setError('Username is taken.');
  flush();
  expect(screen.getByRole('alert')).toHaveTextContent('Username is taken.');
  expect(screen.getByRole('textbox')).toHaveValue('avery');
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a failed second save clears the previous confirmation', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  renderUi(() => (
    <FormScreen
      screenId="repeat-save"
      breadcrumbs={[{ name: 'Editor' }]}
      submit={{
        label: 'Save',
        successLabel: 'Saved',
        errorLabel: 'Save failed',
        operation: (): Promise<void> => {
          attempts += 1;
          return attempts === 2
            ? Promise.reject(new Error('offline'))
            : Promise.resolve();
        },
      }}
    >
      <input aria-label="Name" />
    </FormScreen>
  ));
  const save = screen.getByRole('button', { name: 'Save' });
  await user.click(save);
  expect(screen.getByTestId('toast')).toHaveTextContent('Saved');
  await user.click(save);
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Save failed');
});
