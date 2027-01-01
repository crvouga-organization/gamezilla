import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush, Show } from 'solid-js';
import { Action, useContinuation } from '../src/semantic-action';
import { SignInMethods } from '../src/semantic-field';
import { TaskContext } from './task-context';

test('a remounted email method can receive focus on return from a form', () => {
  const [open, setOpen] = createSignal(false);
  const view = renderWithI18n(() => {
    const continuation = useContinuation({ reveal: true });
    return (
      <TaskContext scope="content">
        <Show
          when={open()}
          fallback={
            <SignInMethods
              purpose="verify"
              providers={[]}
              onSelect={() => undefined}
              testId={(provider) => provider}
              email={{
                start: () => setOpen(true),
                testId: 'email',
                continuation,
              }}
            />
          }
        >
          <Action
            purpose="alternative"
            label="Back"
            run={() => {
              setOpen(false);
              continuation.resume();
            }}
          />
        </Show>
      </TaskContext>
    );
  });
  try {
    view.getByTestId('email').click();
    flush();
    expect(view.queryByTestId('email')).toBeNull();
    const back = view.getByRole('button', { name: 'Back' });
    back.focus();
    back.click();
    flush();
    expect(view.getByTestId('email')).toHaveFocus();
  } finally {
    view.unmount();
  }
});
