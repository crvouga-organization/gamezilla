import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { EmailLinkRefusedError } from '@platform/sign-in-client/email-link-refused-error';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { EmailSignInSurface } from '@product/auth-client/email-sign-in-surface';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

function mountEmail(resend?: () => Promise<void>) {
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
      return sent.length > 1 && resend ? resend() : pending.promise;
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

test('a refused resend stays beside the action and keeps the pasted link for retry', async () => {
  let refused = true;
  const form = mountEmail(async () => {
    if (refused) throw new EmailLinkRefusedError('throttled', 'try_later');
  });
  form.enter('alex@example.com');
  form.pending.resolve();
  const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
  fireEvent.input(link, { target: { value: 'pasted link' } });
  const send = screen.getByTestId(Handles.authEmailResendLink);
  fireEvent.click(send);
  const reason = await screen.findByText('Too many attempts. Try again later.');
  expect(send.parentElement?.contains(reason)).toBe(true);
  expect(
    screen.getByText("Couldn't send a new link to alex@example.com")
  ).toBeTruthy();
  expect(screen.queryByText(/a sign-in link is on its way/)).toBeNull();
  expect(link).toHaveValue('pasted link');
  refused = false;
  fireEvent.click(send);
  const sent = await screen.findByText('New link sent');
  // Beside the action, not a toast over it: a short dialog has no room for one.
  expect(send.parentElement?.contains(sent)).toBe(true);
  expect(sent).toHaveAttribute('aria-live', 'polite');
  expect(reason.isConnected).toBe(false);
  expect(screen.getByText(/a sign-in link is on its way/)).toBeTruthy();
  expect(link).toHaveValue('pasted link');
});
