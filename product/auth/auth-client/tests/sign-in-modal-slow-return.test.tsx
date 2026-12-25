import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInModal } from '@product/auth-client/sign-in-modal';
import { useSignInPending } from '@product/auth-client/sign-in-pending';
import { SESSION_TOKEN_KEY } from '@product/auth-shared/auth-storage-keys';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { signInReturnFixture } from './sign-in-lifecycle-fixture';

afterEach(cleanup);

function ReturnedDialog(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const pending = useSignInPending();
  const resumePending = () =>
    pending.isHydrated() && pending.pending() !== null;
  return (
    <SignInModal
      visible={props.open || resumePending()}
      onClose={props.onClose}
      resumePending={resumePending()}
      providers={['google']}
      signInUnavailableReason={null}
      onSignIn={() => Promise.resolve()}
      onCreateSeparate={() => Promise.resolve()}
    />
  );
}

async function returnSlowlyAndSignIn(openedByPerson: boolean) {
  const world = await signInReturnFixture({ returnedAfterMs: 40_000 });
  const [open, setOpen] = createSignal(openedByPerson);
  const Providers = (props: { children: JSX.Element }) => (
    <world.Providers>{props.children}</world.Providers>
  );
  renderWithI18n(() => (
    <Providers>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <ReturnedDialog open={open()} onClose={() => setOpen(false)} />
      </TaskContext>
    </Providers>
  ));
  world.publish({ isHydrated: true, session: null, error: null });
  flush();
  world.time.clock.advance(2_000);
  await world.store.write(SESSION_TOKEN_KEY, 'ready-alice-session');
  flush();
  return world;
}

function shows(testId: string): boolean {
  return screen.queryByTestId(testId) !== null;
}

test.each([
  ['the person opened', true],
  ['only the pending sign-in holds open', false],
] as const)(
  'a dialog %s ends in a Signed in toast after a slow return, never a timeout',
  async (_name, openedByPerson) => {
    const world = await returnSlowlyAndSignIn(openedByPerson);
    const toast = screen.getByTestId(Handles.authSignedInDone);
    expect(toast.getAttribute('data-component')).toBe('Notice');
    expect(toast.getAttribute('data-tone')).toBe('success');
    expect(toast.closest('[data-component="ToastStack"]')).not.toBeNull();
    expect(toast.textContent).toBe('Signed in');
    expect(shows(Handles.authSignInOutcome)).toBe(true);
    expect(shows(Handles.authSignInFailed)).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    world.time.clock.advance(60_000);
    flush();
    expect(shows(Handles.authSignInFailed)).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(shows(Handles.authSignedInDone)).toBe(false);
  }
);
