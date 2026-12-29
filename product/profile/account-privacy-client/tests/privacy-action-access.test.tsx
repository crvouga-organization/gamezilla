import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ExportChoice } from '@product/account-privacy-client/export-choice';
import type { PrivacyActionAccess } from '@product/account-privacy-client/privacy-action-access';
import { PrivacyScreenView } from '@product/account-privacy-client/privacy-screen-view';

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
  await waitFor(() => expect(screen.getByTestId('toast-retry')).toBeDefined());
  expect(screen.getByTestId('toast').textContent).toContain(
    'The request was refused. Sign in, then try again.'
  );
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.getByTestId('privacy-export-access')).toBeDefined();
  expect(requests).toBe(1);
});

// regression: privacy-current-access-obsolete-actions
test('an existing replacement confirmation stays mounted when live access changes', async () => {
  const [access, setAccess] = createSignal<PrivacyActionAccess>(allowed);
  let requests = 0;
  mount(() => (
    <ExportChoice
      access={access()}
      row={null}
      phase="readyToReplace"
      replacing={true}
      onRequest={async () => {
        requests += 1;
      }}
      onReviewReplace={() => undefined}
      onCancelReplace={() => undefined}
    />
  ));
  setAccess(denied);
  flush();
  expect(screen.getByRole('dialog').textContent).toContain(
    'Replace your ready export?'
  );
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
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
});

test('the narrow deletion dialog names permanence before the short destructive action', () => {
  mount(
    () => (
      <PrivacyScreenView
        status="ready"
        row={null}
        exportPhase="none"
        exportAccess={allowed}
        deletionAccess={allowed}
        replacingExport={false}
        download={{ kind: 'none' }}
        deletionConfirming
        deletionReceipt={null}
        onRequestExport={done}
        onReviewReplaceExport={done}
        onCancelReplaceExport={done}
        onReviewDelete={done}
        onCancelDelete={done}
        onConfirmDelete={done}
      />
    ),
    320
  );
  flush();
  expect(screen.getByTestId('privacy-delete-modal').textContent).toContain(
    'Confirm permanent deletion'
  );
  expect(screen.getByTestId('privacy-delete-confirm').textContent).toBe(
    'Delete account'
  );
});

// regression: privacy-page-moves-behind-deletion
test('the page behind the deletion dialog keeps its place while the account goes', () => {
  const [access, setAccess] = createSignal<PrivacyActionAccess>(allowed);
  const [confirming, setConfirming] = createSignal(true);
  mount(() => (
    <PrivacyScreenView
      status="ready"
      row={null}
      exportPhase="none"
      exportAccess={access()}
      deletionAccess={access()}
      replacingExport={false}
      download={{ kind: 'none' }}
      deletionConfirming={confirming()}
      deletionReceipt={null}
      onRequestExport={done}
      onReviewReplaceExport={done}
      onCancelReplaceExport={done}
      onReviewDelete={done}
      onCancelDelete={() => setConfirming(false)}
      onConfirmDelete={done}
    />
  ));
  flush();
  setAccess(denied);
  flush();
  expect(screen.queryAllByTestId('privacy-export-access')).toHaveLength(0);
  expect(screen.getByTestId('privacy-export-request')).toBeDefined();
  expect(screen.getByTestId('privacy-delete-review')).toBeDefined();

  setConfirming(false);
  flush();
  expect(screen.queryAllByTestId('privacy-export-access')).toHaveLength(2);
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.queryByTestId('privacy-delete-review')).toBeNull();
});
