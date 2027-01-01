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

test('a failed export keeps one named request and one inline explanation until it succeeds', async () => {
  const retry = Promise.withResolvers<void>();
  let attempts = 0;
  const { onRequest } = mount(null, async () => {
    if (++attempts === 1) throw new Error('503 internal detail');
    await retry.promise;
  });
  fireEvent.click(requestButton());
  const error = await screen.findByTestId('privacy-export-error');
  expect(error).toHaveTextContent("Couldn't request the export");
  expect(requestButton()).toHaveAccessibleDescription(error.textContent ?? '');
  expect(error).not.toHaveTextContent('503');
  expect(screen.queryByTestId('toast-retry')).toBeNull();
  expect(
    screen.getAllByRole('button', { name: 'Request data export' })
  ).toHaveLength(1);
  fireEvent.click(requestButton());
  fireEvent.click(requestButton());
  expect(requestButton()).toBeDisabled();
  expect(onRequest).toHaveBeenCalledTimes(2);
  expect(error).toBeVisible();
  retry.resolve();
  await waitFor(() =>
    expect(screen.queryByTestId('privacy-export-error')).toBeNull()
  );
  expect(onRequest).toHaveBeenCalledTimes(2);
});

test('an arriving file cannot convert a pending request into a second submission', async () => {
  const pending = Promise.withResolvers<void>();
  let attempts = 0;
  const { onRequest, setRow } = mount(null, async () => {
    if (++attempts === 1) await pending.promise;
  });
  fireEvent.click(requestButton());
  setRow(ready);
  flush();
  expect(requestButton()).toBeDisabled();
  fireEvent.click(requestButton());
  expect(screen.queryByRole('dialog')).toBeNull();
  pending.reject(explained('The export could not be requested.'));
  await screen.findByTestId('privacy-export-error');
  fireEvent.click(requestButton());
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Replace your ready export?'
  );
  expect(onRequest).toHaveBeenCalledTimes(1);
  fireEvent.click(confirmButton());
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
  expect(screen.queryByTestId('privacy-export-error')).toBeNull();
  expect(onRequest).toHaveBeenCalledTimes(2);
});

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
