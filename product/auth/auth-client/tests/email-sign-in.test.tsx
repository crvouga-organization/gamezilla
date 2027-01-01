import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { EmailLinkRefusedError } from '@platform/sign-in-client/email-link-refused-error';
import type { SignInOptions } from '@platform/sign-in-shared/auth-client-port';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { EmailSignInSurface } from '@product/auth-client/email-sign-in-surface';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

function emailFixture(nextRequest?: () => Promise<void>) {
  const sent: string[] = [];
  const options: Array<SignInOptions | undefined> = [];
  const verified: string[] = [];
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
    requestEmailLink: (address: string, request?: SignInOptions) => {
      sent.push(address);
      options.push(request);
      return sent.length > 1 && nextRequest ? nextRequest() : pending.promise;
    },
    signInWithEmailLink: async (link: string) => {
      verified.push(link);
    },
  };
  return { port, sent, options, verified, pending };
}

function mountEmail(
  nextRequest?: () => Promise<void>,
  viewport = { width: 390, height: 844 },
  pendingLink: string | null = null
) {
  const time = createHarnessClock();
  const [visible, setVisible] = createSignal(true);
  const fixture = emailFixture(nextRequest);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={viewport}>
        <AuthClientProvider port={fixture.port}>
          <EmailSignInSurface
            visible={visible()}
            onClose={() => setVisible(false)}
            start={(run) => run()}
            pendingLink={pendingLink}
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
  return { ...fixture, field, enter, setVisible, clock: time.clock };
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

test.each([
  [390, 844],
  [1280, 800],
] as const)(
  'changing email steps at %d×%d focuses the new field in the same dialog',
  async (width, height) => {
    renderWithI18n(() => (
      <Action purpose="support" label="Continue" run={() => undefined} />
    ));
    const opener = screen.getByRole('button', { name: 'Continue' });
    opener.focus();
    const form = mountEmail(undefined, { width, height });
    const dialog = screen.getByRole('dialog');
    expect(form.field()).toHaveFocus();
    form.enter('alex@example.com');
    form.pending.resolve();
    const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
    expect(link).toHaveFocus();
    expect(dialog).toHaveTextContent(/open the link/i);
    expect(dialog).toHaveTextContent(/works once/i);
    expect(dialog).toHaveTextContent(/10 minutes after/i);
    expect(link).toHaveAttribute('placeholder', 'Paste link or code');
    expect(link).toHaveAttribute('autocomplete', 'off');
    expect(link).toHaveAccessibleDescription(/touch and hold.*paste/i);
    expect(screen.getByTestId(Handles.authEmailLink)).toHaveAttribute(
      'data-sensitive',
      'true'
    );
    fireEvent.click(screen.getByTestId(Handles.authEmailChangeAddress));
    flush();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(form.field()).toHaveFocus();
    expect(form.field()).toHaveValue('alex@example.com');
    form.setVisible(false);
    flush();
    expect(opener).toHaveFocus();
  }
);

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
    expect(screen.getByText('Check sam@example.com')).toBeTruthy()
  );
});

test('a throttled first request does not invite the same request by click or Enter', async () => {
  const form = mountEmail();
  form.enter('alex@example.com');
  form.pending.reject(new EmailLinkRefusedError('throttled', 'try_later'));
  const reason = await screen.findByText(/Too many attempts/);
  const request = screen.getByTestId(Handles.authEmailRequestLink);
  expect(request.parentElement?.contains(reason)).toBe(true);
  expect(reason).toHaveAttribute('role', 'alert');
  expect(form.field()).toHaveValue('alex@example.com');
  expect(request).toBeDisabled();
  fireEvent.click(request);
  form.enter('Alex@example.com');
  expect(form.sent).toEqual(['alex@example.com']);
  fireEvent.input(form.field(), { target: { value: 'sam@example.com' } });
  flush();
  expect(reason.isConnected).toBe(false);
  expect(request).toBeEnabled();
});

test('a temporary failure allows retry and keeps the pasted link', async () => {
  let refused = true;
  const form = mountEmail(async () => {
    if (refused) throw new Error('unexpected service failure');
  });
  form.enter('alex@example.com');
  form.pending.resolve();
  const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
  fireEvent.input(link, { target: { value: 'pasted link' } });
  const send = screen.getByTestId(Handles.authEmailResendLink);
  fireEvent.click(send);
  const reason = await screen.findByText("Couldn't send the link");
  expect(send.parentElement?.contains(reason)).toBe(true);
  expect(
    screen.getByText("Couldn't send a new link to alex@example.com")
  ).toBeTruthy();
  expect(screen.queryByText('Check alex@example.com')).toBeNull();
  expect(link).toHaveValue('pasted link');
  refused = false;
  fireEvent.click(send);
  const sent = await screen.findByText('New link requested');
  expect(send.parentElement?.contains(sent)).toBe(true);
  expect(sent).toHaveAttribute('aria-live', 'polite');
  expect(reason.isConnected).toBe(false);
  expect(screen.getByText('Check alex@example.com')).toBeTruthy();
  expect(link).toHaveValue('pasted link');
});

test.each([
  [320, 568],
  [1366, 820],
] as const)(
  'resend throttling at %d×%d keeps verification available without guessing a retry time',
  async (width, height) => {
    const form = mountEmail(
      async () => {
        throw new EmailLinkRefusedError('throttled', 'try_later');
      },
      { width, height }
    );
    form.enter('alex@example.com');
    form.pending.resolve();
    const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
    const pasted = 'https://app.example/sso-callback?email_link=example';
    fireEvent.input(link, { target: { value: pasted } });
    const resend = screen.getByTestId(Handles.authEmailResendLink);
    fireEvent.click(resend);
    const alert = await screen.findByRole('alert');
    expect(resend).toBeDisabled();
    expect(alert).toHaveTextContent(/unused link/);
    expect(alert).toHaveTextContent(/later/);
    expect(alert).not.toHaveTextContent(/\d/);
    form.clock.advance(60_000);
    flush();
    expect(resend).toBeDisabled();
    fireEvent.click(resend);
    expect(form.sent).toHaveLength(2);
    expect(link).toHaveValue(pasted);
    expect(screen.getByTestId(Handles.authEmailSignIn)).toBeEnabled();
    expect(form.verified).toEqual([]);
    fireEvent.keyDown(link, { key: 'Enter' });
    flush();
    expect(form.verified).toEqual([pasted]);
    expect(link).toHaveValue('');
  }
);

test('a slow resend never blocks verification or changes a reopened form', async () => {
  const delivery = Promise.withResolvers<void>();
  const form = mountEmail(() => delivery.promise);
  form.enter('alex@example.com');
  form.pending.resolve();
  const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
  const resend = screen.getByTestId(Handles.authEmailResendLink);
  fireEvent.click(resend);
  flush();
  fireEvent.click(resend);
  form.clock.advance(500);
  flush();
  expect(form.sent).toHaveLength(2);
  expect(resend).toBeDisabled();
  expect(resend).toHaveAttribute('aria-busy', 'true');
  fireEvent.input(link, { target: { value: 'current-code' } });
  flush();
  const verify = screen.getByTestId(Handles.authEmailSignIn);
  expect(verify).toBeEnabled();
  fireEvent.click(verify);
  flush();
  expect(form.verified).toEqual(['current-code']);
  form.setVisible(false);
  flush();
  form.setVisible(true);
  flush();
  fireEvent.input(form.field(), { target: { value: 'alex@example.com' } });
  delivery.reject(new EmailLinkRefusedError('throttled', 'try_later'));
  await delivery.promise.catch(() => undefined);
  flush();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId(Handles.authEmailRequestLink)).toBeEnabled();
  expect(form.sent).toHaveLength(2);
});

test('a returning player can submit an unused code without requesting more mail', async () => {
  const form = mountEmail();
  fireEvent.click(
    screen.getByRole('button', { name: 'I already have a link' })
  );
  const link = await screen.findByRole('textbox', { name: 'Sign-in link' });
  expect(link).toHaveFocus();
  expect(screen.queryByTestId(Handles.authEmailResendLink)).toBeNull();
  expect(screen.queryByText(/Check .+@/)).toBeNull();
  fireEvent.input(link, { target: { value: '  ' } });
  flush();
  fireEvent.keyDown(link, { key: 'Enter' });
  expect(form.verified).toEqual([]);
  expect(screen.getByTestId(Handles.authEmailSignIn)).toBeDisabled();
  fireEvent.input(link, { target: { value: '  example-code  ' } });
  flush();
  fireEvent.click(screen.getByTestId(Handles.authEmailSignIn));
  expect(form.sent).toEqual([]);
  expect(form.verified).toEqual(['example-code']);
});

test('a throttled address can use a current link or request mail after returning later', async () => {
  const form = mountEmail(async () => undefined);
  form.enter('alex@example.com');
  form.pending.reject(new EmailLinkRefusedError('throttled', 'try_later'));
  await screen.findByRole('alert');
  fireEvent.click(
    screen.getByRole('button', { name: 'I already have a link' })
  );
  const field = await screen.findByRole('textbox', { name: 'Sign-in link' });
  fireEvent.input(field, { target: { value: 'existing' } });
  flush();
  fireEvent.click(
    screen.getByRole('button', { name: 'Back to email address' })
  );
  flush();
  expect(form.field()).toHaveFocus();
  expect(screen.getByTestId(Handles.authEmailRequestLink)).toBeDisabled();
  expect(form.sent).toHaveLength(1);
  form.setVisible(false);
  flush();
  form.clock.advance(600_000);
  form.setVisible(true);
  flush();
  expect(form.field()).toHaveValue('');
  form.enter('alex@example.com');
  const current = await screen.findByRole('textbox', { name: 'Sign-in link' });
  expect(current).toHaveValue('');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(form.sent).toHaveLength(2);
});

test.each(['accepted', 'limited'] as const)(
  'a late %s resend cannot change the next address or disclose the old link',
  async (result) => {
    const late = Promise.withResolvers<void>();
    const form = mountEmail(async () => {
      if (form.sent.length === 2) await late.promise;
    });
    form.enter('alex@example.com');
    form.pending.resolve();
    const field = await screen.findByRole('textbox', { name: 'Sign-in link' });
    fireEvent.input(field, { target: { value: 'old' } });
    fireEvent.click(screen.getByTestId(Handles.authEmailResendLink));
    flush();
    expect(form.sent).toHaveLength(2);
    fireEvent.click(screen.getByTestId(Handles.authEmailChangeAddress));
    flush();
    form.enter('sam@example.com');
    const current = await screen.findByRole('textbox', {
      name: 'Sign-in link',
    });
    if (result === 'limited')
      late.reject(new EmailLinkRefusedError('throttled', 'try_later'));
    else late.resolve();
    await late.promise.catch(() => undefined);
    await Promise.resolve();
    flush();
    expect(current).toHaveValue('');
    expect(screen.getByText('Check sam@example.com')).toBeTruthy();
    expect(screen.queryByText(/New link requested/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId(Handles.authEmailResendLink)).toBeEnabled();
    expect(form.verified).toEqual([]);
  }
);

test('a pending account connection keeps its proof on the request and resend', async () => {
  const form = mountEmail(
    async () => {
      throw new HttpNetworkError('offline');
    },
    { width: 375, height: 667 },
    'proof'
  );
  expect(
    screen.queryByRole('button', { name: 'I already have a link' })
  ).toBeNull();
  form.enter('alex@example.com');
  form.pending.resolve();
  const field = await screen.findByRole('textbox', { name: 'Sign-in link' });
  const resend = screen.getByTestId(Handles.authEmailResendLink);
  fireEvent.click(resend);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /needs a connection/
  );
  expect(resend).toBeEnabled();
  expect(form.options).toEqual([
    { pendingLink: 'proof' },
    { pendingLink: 'proof' },
  ]);
  expect(form.verified).toEqual([]);
  fireEvent.input(field, { target: { value: 'proof-link' } });
  flush();
  fireEvent.click(screen.getByTestId(Handles.authEmailSignIn));
  expect(form.verified).toEqual(['proof-link']);
});
