import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ExportChoice } from '@product/account-privacy-client/export-choice';
import type { PrivacyActionAccess } from '@product/account-privacy-client/privacy-action-access';
import {
  PrivacyScreenView,
  type PrivacyScreenViewProps,
} from '@product/account-privacy-client/privacy-screen-view';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);
const allowed: PrivacyActionAccess = { kind: 'allowed' };
const denied = {
  kind: 'denied',
  denial: {
    subject: 'permission',
    title: 'Prove the account again to continue',
    dataSet: { testid: 'privacy-export-access' },
    action: { label: 'Sign in', onPress: () => undefined },
  },
} satisfies PrivacyActionAccess;
function mount(ui: () => JSX.Element, width = 390) {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width, height: 844 }}>
        {ui()}
      </TaskContext>
    </ClockProvider>
  ));
}
const done = async () => undefined;

// regression: privacy-current-access-obsolete-actions
test('an idle export uses its current permission and recovers when permission changes', () => {
  const [access, setAccess] = createSignal<PrivacyActionAccess>(denied);
  let requests = 0;
  mount(() => (
    <ExportChoice
      access={access()}
      row={null}
      phase="none"
      replacing={false}
      onRequest={async () => {
        requests += 1;
      }}
      onReviewReplace={() => undefined}
      onCancelReplace={() => undefined}
    />
  ));
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.getByTestId('privacy-export-access').textContent).toContain(
    'Prove the account again'
  );
  expect(requests).toBe(0);
  setAccess(allowed);
  flush();
  expect(screen.queryByTestId('privacy-export-access')).toBeNull();
  fireEvent.click(screen.getByTestId('privacy-export-request'));
  expect(requests).toBe(1);
});

// regression: privacy-current-access-obsolete-actions
test('permission changing during a request retains its failure and retry outcome', async () => {
  const [access, setAccess] = createSignal<PrivacyActionAccess>(allowed);
  let rejectRequest: ((reason: Error) => void) | undefined;
  let requests = 0;
  mount(() => (
    <ExportChoice
      access={access()}
      row={null}
      phase="none"
      replacing={false}
      onRequest={() => {
        requests += 1;
        return new Promise<void>((_resolve, reject) => {
          rejectRequest = reject;
        });
      }}
      onReviewReplace={() => undefined}
      onCancelReplace={() => undefined}
    />
  ));
  fireEvent.click(screen.getByTestId('privacy-export-request'));
  setAccess(denied);
  flush();
  expect(screen.getByTestId('privacy-export-request')).toBeDefined();
  rejectRequest?.(
    explained('The request was refused. Sign in, then try again.')
  );
  await waitFor(() =>
    expect(screen.getByTestId('privacy-export-error')).toHaveTextContent(
      'The request was refused. Sign in, then try again.'
    )
  );
  expect(screen.queryByTestId('toast-retry')).toBeNull();
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.getByTestId('privacy-export-access')).toBeDefined();
  setAccess(allowed);
  flush();
  expect(screen.getByTestId('privacy-export-request')).toBeEnabled();
  expect(requests).toBe(1);
});

// regression: privacy-current-access-obsolete-actions
test('losing access invalidates a replacement review without submitting it', async () => {
  const [access, setAccess] = createSignal<PrivacyActionAccess>(allowed);
  const [replacing, setReplacing] = createSignal(true);
  let requests = 0;
  mount(() => (
    <ExportChoice
      access={access()}
      row={null}
      phase="readyToReplace"
      replacing={replacing()}
      onRequest={async () => {
        requests += 1;
      }}
      onReviewReplace={() => setReplacing(true)}
      onCancelReplace={() => setReplacing(false)}
    />
  ));
  expect(screen.getByRole('dialog').textContent).toContain(
    'Replace your ready export?'
  );
  setAccess(denied);
  flush();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.getByTestId('privacy-export-access')).toBeVisible();
  setAccess(allowed);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByTestId('privacy-export-request'));
  expect(requests).toBe(0);
  fireEvent.click(screen.getByTestId('privacy-export-replace-confirm'));
  await waitFor(() =>
    expect(screen.getByRole('dialog').textContent).toContain(
      'New export requested'
    )
  );
  expect(requests).toBe(1);
});

// regression: privacy-current-access-obsolete-actions
test('a live denial does not erase an earlier refusal notice or preparing export status', () => {
  mount(() => (
    <ExportChoice
      access={denied}
      row={null}
      phase="preparing"
      replacing={false}
      denial={{
        ...denied.denial,
        title: 'Earlier request was refused',
        dataSet: { testid: 'earlier-refusal' },
      }}
      onRequest={done}
      onReviewReplace={() => undefined}
      onCancelReplace={() => undefined}
    />
  ));
  expect(screen.getByTestId('earlier-refusal').textContent).toContain(
    'Earlier request was refused'
  );
  expect(screen.getByTestId('privacy-export-preparing').textContent).toContain(
    'being prepared'
  );
  expect(screen.queryByTestId('privacy-export-deadline')).toBeNull();
  expect(screen.getByTestId('privacy-export-access')).toBeDefined();
  expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
});

const receipt = {
  eraseBy: '2026-12-02T12:00:00.000Z',
  cancellationComplete: false,
};

function privacy(
  task: PrivacyScreenViewProps['task'],
  props: Partial<PrivacyScreenViewProps> = {}
) {
  const onNavigate = mock((_href: string) => undefined);
  const onReviewDelete = mock(() => undefined);
  const onConfirmDelete = mock(done);
  const onRequestExport = mock(done);
  mount(
    () => (
      <PrivacyScreenView
        task={task}
        onNavigate={onNavigate}
        status="ready"
        row={null}
        exportPhase={props.exportPhase ?? 'none'}
        exportAccess={props.exportAccess ?? allowed}
        exportDenial={props.exportDenial}
        deletionAccess={props.deletionAccess ?? allowed}
        deletionDenial={props.deletionDenial}
        replacingExport={props.replacingExport ?? false}
        download={props.download ?? { kind: 'none' }}
        deletionConfirming={props.deletionConfirming ?? false}
        deletionPending={props.deletionPending}
        deletionFailure={props.deletionFailure}
        deletionReceipt={props.deletionReceipt ?? null}
        onRequestExport={onRequestExport}
        onReviewReplaceExport={done}
        onCancelReplaceExport={done}
        onReviewDelete={onReviewDelete}
        onCancelDelete={props.onCancelDelete ?? done}
        onConfirmDelete={props.onConfirmDelete ?? onConfirmDelete}
      />
    ),
    320
  );
  return { onNavigate, onReviewDelete, onConfirmDelete, onRequestExport };
}

for (const reason of ['requires_connection', 'requires_recent_proof']) {
  for (const task of ['export', 'delete'] as const) {
    test(`${task} refusal for ${reason} leaves one way forward and never replays`, () => {
      const [blocked, setBlocked] = createSignal(true);
      const signIn = mock(() => undefined);
      const denial = () =>
        blocked()
          ? {
              subject: 'permission' as const,
              title:
                reason === 'requires_connection'
                  ? 'Reconnect'
                  : 'Prove your account',
              dataSet: { testid: 'refused', reason },
              action:
                reason === 'requires_connection'
                  ? undefined
                  : { label: 'Sign in', onPress: signIn },
            }
          : undefined;
      const actions = privacy(task, {
        get exportDenial() {
          return denial();
        },
        get deletionDenial() {
          return denial();
        },
      });
      const id =
        task === 'export' ? 'privacy-export-request' : 'privacy-delete-review';
      expect(screen.queryByTestId(id)).toBeNull();
      expect(screen.getByTestId('refused')).toBeVisible();
      if (reason === 'requires_recent_proof') {
        fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
        expect(signIn).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId(id)).toBeNull();
      } else expect(screen.queryByTestId('refused-action')).toBeNull();
      setBlocked(false);
      flush();
      expect(screen.getByTestId(id)).toBeEnabled();
      expect(actions.onRequestExport).not.toHaveBeenCalled();
      expect(actions.onReviewDelete).not.toHaveBeenCalled();
      expect(actions.onConfirmDelete).not.toHaveBeenCalled();
    });
  }
}

test('a denied download cannot be replaced, even with a stale review', () => {
  privacy('export', {
    exportPhase: 'readyToReplace',
    download: denied,
    replacingExport: true,
  });
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.queryByTestId('privacy-export-replace-confirm')).toBeNull();
  expect(screen.queryByTestId('privacy-export-summary')).toBeNull();
});

test('a download refusal leads once even while the ready phase is catching up', () => {
  privacy('export', { download: denied });
  expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
});

test('a refusal hides stale private file links before the ready phase updates', () => {
  privacy('export', {
    exportDenial: denied.denial,
    download: { kind: 'ready', summary: 'Private summary', detail: '{}' },
  });
  expect(screen.queryByTestId('privacy-export-summary')).toBeNull();
  expect(screen.queryByTestId('privacy-export-detail')).toBeNull();
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
});

function expectNoDeletion() {
  expect(screen.queryByTestId('privacy-deletion-task')).toBeNull();
  expect(screen.queryByTestId('privacy-consequences')).toBeNull();
  expect(screen.queryByTestId('privacy-delete-modal')).toBeNull();
}

test('Profile offers separate destinations, including a past receipt, without starting work', () => {
  const actions = privacy('privacy', { deletionReceipt: receipt });
  for (const task of ['export', 'delete', 'receipt']) {
    const link = screen.getByTestId(`privacy-open-${task}`);
    const href = `/profile/privacy?task=${task}`;
    expect(link).toHaveAttribute('href', href);
    fireEvent.click(link);
    expect(actions.onNavigate).toHaveBeenLastCalledWith(href);
  }
  expectNoDeletion();
  expect(screen.queryByTestId('privacy-export-task')).toBeNull();
  expect(screen.queryByTestId('privacy-deletion-outcome')).toBeNull();
  expect(actions.onReviewDelete).not.toHaveBeenCalled();
  expect(actions.onConfirmDelete).not.toHaveBeenCalled();
  expect(actions.onRequestExport).not.toHaveBeenCalled();
});

test('an export stays focused even with a device receipt and stale deletion state', () => {
  privacy('export', { deletionReceipt: receipt, deletionConfirming: true });
  expect(screen.getByTestId('privacy-export-request')).toBeDefined();
  expect(screen.queryByTestId('privacy-deletion-outcome')).toBeNull();
  expectNoDeletion();
});

test('a foreign export offers no request, replacement or deletion for the current account', () => {
  privacy('export', {
    download: { kind: 'ownerDenied' },
    exportPhase: 'readyToReplace',
    replacingExport: true,
  });
  expect(screen.getByTestId('privacy-export-owner-denial')).toBeDefined();
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.queryByTestId('privacy-export-replace-modal')).toBeNull();
  expectNoDeletion();
});

test('a receipt shows the deadline and cancellation status without actions or permission prompts', () => {
  privacy('receipt', {
    deletionReceipt: receipt,
    deletionAccess: denied,
    exportAccess: denied,
    deletionConfirming: true,
    replacingExport: true,
  });
  expect(screen.getByTestId('privacy-deletion-outcome')).toHaveTextContent(
    'Dec 2, 2026'
  );
  expect(screen.getByTestId('privacy-cancellation-outcome')).toHaveTextContent(
    'still being completed'
  );
  expect(screen.queryByTestId('privacy-export-task')).toBeNull();
  expect(screen.queryByTestId('privacy-export-access')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expectNoDeletion();
});

test('the receipt replaces review immediately and keeps the success dialog until Done', async () => {
  const [acknowledged, acknowledge] = createSignal(false);
  const [confirming, setConfirming] = createSignal(true);
  privacy('delete', {
    get deletionReceipt() {
      return acknowledged() ? receipt : null;
    },
    get deletionConfirming() {
      return confirming();
    },
    onConfirmDelete: async () => {
      acknowledge(true);
    },
    onCancelDelete: () => setConfirming(false),
  });
  expect(screen.queryByTestId('privacy-deletion-receipt')).toBeNull();
  fireEvent.click(screen.getByTestId('privacy-delete-confirm'));
  await waitFor(() =>
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Account deletion confirmed'
    )
  );
  expect(screen.getByTestId('privacy-deletion-outcome')).toHaveTextContent(
    'Dec 2, 2026'
  );
  expect(screen.queryByTestId('privacy-deletion-task')).toBeNull();
  expect(screen.queryByTestId('privacy-consequences')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByRole('heading', { name: 'Deletion confirmed' })
  ).toHaveFocus();
  expect(screen.getByTestId('privacy-deletion-outcome')).toHaveAttribute(
    'role',
    'status'
  );
  expect(screen.getByTestId('privacy-deletion-outcome')).toHaveTextContent(
    'Dec 2, 2026'
  );
  expectNoDeletion();
});

test('a receipt address without a local receipt never falls back to a destructive task', () => {
  privacy('receipt');
  expect(
    screen.getByText('No deletion receipt is available on this device.')
  ).toBeDefined();
  expect(screen.queryByTestId('privacy-export-task')).toBeNull();
  expectNoDeletion();
});

test('deletion explains retention and opens review without exporting or deleting', () => {
  const actions = privacy('delete');
  expect(screen.getByTestId('privacy-retention')).toHaveTextContent('7 years');
  expect(screen.getByTestId('privacy-consequences')).toHaveTextContent(
    'not refunded'
  );
  expect(screen.queryByTestId('privacy-export-task')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByTestId('privacy-export-first'));
  expect(actions.onNavigate).toHaveBeenCalledWith(
    '/profile/privacy?task=export'
  );
  expect(actions.onReviewDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('privacy-delete-review'));
  expect(actions.onReviewDelete).toHaveBeenCalledTimes(1);
  expect(actions.onConfirmDelete).not.toHaveBeenCalled();
  expect(actions.onRequestExport).not.toHaveBeenCalled();
});

test('the narrow deletion dialog names permanence before the short destructive action', () => {
  privacy('delete', { deletionConfirming: true });
  flush();
  expect(screen.getByTestId('privacy-delete-modal').textContent).toContain(
    'Confirm permanent deletion'
  );
  expect(screen.getByTestId('privacy-delete-confirm').textContent).toBe(
    'Delete account'
  );
});

test('closing pending deletion keeps it visible and disabled until a late refusal settles', async () => {
  const pending = Promise.withResolvers<void>();
  const [confirming, setConfirming] = createSignal(true);
  const [access, setAccess] = createSignal<PrivacyActionAccess>(allowed);
  const onConfirmDelete = mock(() => pending.promise);
  const actions = privacy('delete', {
    get deletionConfirming() {
      return confirming();
    },
    get deletionAccess() {
      return access();
    },
    onConfirmDelete,
    onCancelDelete: () => setConfirming(false),
  });
  fireEvent.click(screen.getByTestId('privacy-delete-confirm'));
  setAccess(denied);
  flush();
  const dialog = screen.getByRole('dialog');
  expect(dialog).toBeVisible();
  fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const review = screen.getByTestId('privacy-delete-review');
  expect(review).toBeDisabled();
  expect(screen.queryByTestId('privacy-export-access')).toBeNull();
  expect(screen.getByTestId('privacy-delete-pending')).toHaveTextContent(
    /not confirmed yet/i
  );
  fireEvent.click(review);
  expect(actions.onReviewDelete).not.toHaveBeenCalled();
  pending.reject(explained('Deletion was refused.'));
  await waitFor(() =>
    expect(screen.queryByTestId('privacy-delete-review')).toBeNull()
  );
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  setAccess(allowed);
  flush();
  expect(screen.getByTestId('privacy-delete-review')).toBeEnabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onConfirmDelete).toHaveBeenCalledTimes(1);
});

test('a queued deletion supersedes the offline refusal across reconnect and cannot be confirmed twice', () => {
  const offline = {
    kind: 'denied',
    denial: {
      subject: 'permission',
      title: 'Nothing is saved to send later',
      dataSet: { testid: 'privacy-delete-access' },
    },
  } satisfies PrivacyActionAccess;
  const [access, setAccess] = createSignal<PrivacyActionAccess>(offline);
  const [pending, setPending] = createSignal(true);
  const actions = privacy('delete', {
    get deletionAccess() {
      return access();
    },
    get deletionPending() {
      return pending();
    },
    get deletionFailure() {
      return pending() ? undefined : 'Your deletion request was refused.';
    },
  });
  const status = screen.getByTestId('privacy-delete-pending');
  expect(status).toHaveAttribute('role', 'status');
  expect(status).toHaveTextContent(/not confirmed yet/i);
  expect(status).toHaveTextContent(/automatically/i);
  expect(screen.queryByTestId('privacy-delete-access')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  setAccess(allowed);
  flush();
  expect(screen.getByTestId('privacy-delete-pending')).toBeVisible();
  expect(screen.getByTestId('privacy-delete-review')).toBeDisabled();
  fireEvent.click(screen.getByTestId('privacy-delete-review'));
  expect(actions.onReviewDelete).not.toHaveBeenCalled();
  setPending(false);
  flush();
  expect(screen.queryByTestId('privacy-delete-pending')).toBeNull();
  expect(screen.getByTestId('privacy-delete-failed')).toHaveTextContent(
    'Your deletion request was refused.'
  );
  expect(screen.getByTestId('privacy-delete-review')).toBeEnabled();
  expect(actions.onConfirmDelete).not.toHaveBeenCalled();
});

test('a refused deletion keeps the consequences and lets the owner cancel safely', async () => {
  const [confirming, setConfirming] = createSignal(true);
  const onConfirmDelete = mock(async () => {
    throw explained('The account could not be deleted. Please reconnect.');
  });
  privacy('delete', {
    get deletionConfirming() {
      return confirming();
    },
    onConfirmDelete,
    onCancelDelete: () => setConfirming(false),
  });
  fireEvent.click(screen.getByTestId('privacy-delete-confirm'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Please reconnect.'
  );
  const review = screen.getByRole('dialog', {
    name: 'Confirm permanent deletion',
  });
  expect(review).toHaveTextContent('This cannot be undone.');
  expect(review).toHaveTextContent('Every device will be signed out.');
  expect(review).toHaveTextContent(
    'Your hosted spaces and future subscription charges end.'
  );
  expect(review).toHaveTextContent('Your subscription ends at once.');
  expect(review).toHaveTextContent('subscription credit are not refunded.');
  expect(review).toHaveTextContent('Export first to keep a copy.');
  const retry = screen.getByTestId('privacy-delete-confirm');
  expect(retry).toHaveAccessibleName('Delete account');
  expect(retry).toHaveAttribute('data-intent', 'danger');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onConfirmDelete).toHaveBeenCalledTimes(1);
});
