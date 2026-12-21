import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { EmailSignInSurface } from '@libs/auth-client-ts/email-sign-in-surface';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

function mountEmail() {
  const time = createHarnessClock();
  const [visible, setVisible] = createSignal(true);
  const sent: string[] = [];
  const pending = Promise.withResolvers<void>();
  const port = {
    ...authClientPortDouble({
      provider: 'email',
      session: {
        getSnapshot: () => ({ session: null, isHydrated: true, error: null }),
        subscribe: () => () => undefined,
        refresh: async () => undefined,
      },
    }),
    requestEmailLink: (address: string) => {
      sent.push(address);
      return pending.promise;
    },
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
        <AuthClientProvider port={port}>
          <EmailSignInSurface
            visible={visible()}
            onClose={() => setVisible(false)}
            start={(run) => run()}
            pendingLink={null}
          />
        </AuthClientProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const field = () => screen.getByRole('textbox', { name: 'Email address' });
  const enter = (value: string) => {
    fireEvent.input(field(), { target: { value } });
    flush();
    fireEvent.keyDown(field(), { key: 'Enter' });
    flush();
  };
  return { field, enter, sent, pending, setVisible };
}

test('Enter validates the address like the button and explains corrections inline', () => {
  const form = mountEmail();
  form.enter('alex');
  expect(form.sent).toEqual([]);
  expect(form.field()).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
  form.enter('alex@@example.com');
  expect(screen.getByTestId(Handles.authEmailRequestLink)).toBeDisabled();
  form.enter('alex@example.com');
  expect(screen.queryByText('Enter a valid email address.')).toBeNull();
  expect(form.sent).toEqual(['alex@example.com']);
  expect(form.field()).toBeDisabled();
});

test('an earlier email request cannot advance a reopened form', async () => {
  const form = mountEmail();
  form.enter('alex@example.com');
  form.setVisible(false);
  flush();
  form.setVisible(true);
  flush();
  form.enter('sam@example.com');
  expect(form.sent).toEqual(['alex@example.com', 'sam@example.com']);
  form.pending.resolve();
  await form.pending.promise;
  await waitFor(() =>
    expect(screen.getByText(/If sam@example.com/)).toBeTruthy()
  );
});
