import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PrivacyScreenView } from '@product/account-privacy-client/privacy-screen-view';
import type { AccountPrivacyRow } from '@product/account-privacy-client/use-account-privacy';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const ready: AccountPrivacyRow = {
  owner_id: 'owner',
  export_status: 'Ready',
  requested_at: '2026-11-01T09:00:00.000Z',
  ready_at: '2026-11-01T18:00:00.000Z',
  export_summary: 'The original summary',
  export_detail: '{}',
  deletion_at: null,
  erase_by: null,
  erased_at: null,
  legal_purpose: null,
  legal_end_condition: null,
};

function mount(
  initial: AccountPrivacyRow | null,
  request: () => Promise<void>
) {
  const time = createHarnessClock();
  const [row, setRow] = createSignal(initial);
  const [denial, setDenial] = createSignal<DenialView>();
  const [review, setReview] = createSignal(false);
  const onRequest = mock(request);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 320, height: 568 }}>
        <PrivacyScreenView
          task="export"
          status="ready"
          row={row()}
          exportPhase={row() ? 'readyToReplace' : 'none'}
          exportAccess={{ kind: 'allowed' }}
          exportDenial={denial()}
          download={
            row()
              ? {
                  kind: 'ready',
                  summary: row()?.export_summary ?? '',
                  detail: '{}',
                }
              : { kind: 'none' }
          }
          replacingExport={review()}
          onReviewReplaceExport={() => setReview(true)}
          onCancelReplaceExport={() => setReview(false)}
          onRequestExport={onRequest}
          deletionAccess={{ kind: 'allowed' }}
          deletionConfirming={false}
          deletionReceipt={null}
          onReviewDelete={() => undefined}
          onCancelDelete={() => undefined}
          onConfirmDelete={async () => undefined}
          onNavigate={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { onRequest, setDenial, setRow };
}

const requestButton = () => screen.getByTestId('privacy-export-request');
const confirmButton = () =>
  screen.getByTestId('privacy-export-replace-confirm');

test('replacement consent is specific to the ready file under review', async () => {
  const { onRequest, setRow } = mount(ready, async () => undefined);
  fireEvent.click(requestButton());
  expect(confirmButton()).toBeVisible();
  setRow({
    ...ready,
    ready_at: '2026-11-02T18:00:00.000Z',
    export_summary: 'A different summary',
  });
  flush();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByTestId('privacy-export-summary').getAttribute('href')
  ).toContain('different');
  fireEvent.click(requestButton());
  expect(confirmButton()).toBeVisible();
  expect(onRequest).not.toHaveBeenCalled();
});

test('a late replacement refusal protects the file and proof restores it without repeating consent', async () => {
  const pending = Promise.withResolvers<void>();
  const { onRequest, setDenial } = mount(ready, () => pending.promise);
  const summary = () =>
    screen.getByTestId('privacy-export-summary').getAttribute('href');
  const original = summary();
  fireEvent.click(requestButton());
  fireEvent.click(confirmButton());
  setDenial({
    subject: 'permission',
    title: 'Prove your account',
    action: { label: 'Sign in', onPress: () => undefined },
    dataSet: { testid: 'late-refusal', reason: 'requires_recent_proof' },
  });
  flush();
  expect(screen.getByRole('dialog')).toBeVisible();
  pending.reject(explained('The export was not requested.'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByTestId('privacy-export-request')).toBeNull();
  expect(screen.queryByTestId('privacy-export-summary')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  setDenial(undefined);
  flush();
  expect(summary()).toBe(original);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(requestButton());
  expect(confirmButton()).toBeVisible();
  expect(onRequest).toHaveBeenCalledTimes(1);
});
