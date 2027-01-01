import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { cleanup, screen, waitFor, within } from '@solidjs/testing-library';
import { ReportQueue } from '../src/admin-dashboard-screen';
import { availableAnswer, scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const first = {
  id: 'case-1',
  subject_id: 'bob',
  target_id: 'room',
  target_kind: 'space',
  reason: 'content',
  review_key: 'version-1',
  evidence: 'Old title',
  detail: null,
};
const second = {
  ...first,
  id: 'case-2',
  subject_id: 'sam',
  review_key: 'version-2',
  evidence: 'Other title',
};
const response = { reports: [first] };

function openQueue(queue = response) {
  const device = scriptedEngine(availableAnswer(queue));
  renderWithI18n(() => (
    <device.Provider>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <TaskSession>
          <ReportQueue />
        </TaskSession>
      </TaskContext>
    </device.Provider>
  ));
  return device;
}

async function reviewNext() {
  (await screen.findByRole('button', { name: /^Review next/ })).click();
  await screen.findByText('Old title');
}

function expectRefreshFocus() {
  return waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Refresh reports' })
    )
  );
}

test('the queue lists the next subject without exposing evidence or decisions', async () => {
  const device = openQueue();
  await screen.findByText('1 open report');
  expect(screen.queryByText('Old title')).toBeNull();
  expect(screen.queryByText('Reported account bob')).toBeNull();
  expect(screen.queryByText('Clear space name')).toBeNull();
  await reviewNext();
  expect(screen.getByText('Item ID room')).toBeDefined();
  screen.getByRole('button', { name: 'Close' }).click();
  await waitFor(() => expect(screen.queryByText('Old title')).toBeNull());
  expect(device.mutated).toEqual([]);
});

test('removal requires confirmation and submits the displayed report version without copying the evidence', async () => {
  const device = openQueue();
  await reviewNext();
  screen.getByText('Clear space name').click();
  expect(device.mutated).toEqual([]);
  const dialog = await screen.findByRole('dialog', {
    name: 'Clear space name',
  });
  expect(dialog.textContent).toContain('Reported account bob.');
  expect(dialog.textContent).toContain('Space name · Inappropriate content');
  within(dialog).getByRole('button', { name: 'Clear space name' }).click();
  await waitFor(() => expect(device.refreshed()).toBe(1));
  expect(device.mutated).toEqual([
    {
      name: 'reviewReport',
      args: { reportId: 'case-1', reviewKey: 'version-1', decision: 'remove' },
    },
  ]);
  await screen.findByText('Report closed');
  device.answer(availableAnswer({ reports: [] }));
  screen.getByRole('button', { name: 'Done' }).click();
  await screen.findByText('No open reports');
  await expectRefreshFocus();
});

test('a reorder follows the chosen report, but a new version invalidates confirmation', async () => {
  const device = openQueue();
  await reviewNext();
  device.answer(availableAnswer({ reports: [second, { ...first }] }));
  (
    await screen.findByRole('button', { name: /^Clear space name, report 2,/ })
  ).click();
  const dialog = await screen.findByRole('dialog', {
    name: 'Clear space name',
  });
  const changed = {
    ...first,
    review_key: 'version-2',
    evidence: 'Changed title',
  };
  device.answer(availableAnswer({ reports: [changed] }));
  await within(dialog).findByText(/no longer available/);
  expect(screen.queryByText('Old title')).toBeNull();
  expect(screen.queryByText('Changed title')).toBeNull();
  device.answer(availableAnswer({ reports: [first, second] }));
  await screen.findByText('2 open reports');
  expect(within(dialog).queryByText(/no longer available/)).not.toBeNull();
  within(dialog).getByRole('button', { name: 'Clear space name' }).click();
  expect(device.mutated).toEqual([]);
  within(dialog).getByRole('button', { name: 'Cancel' }).click();
  await expectRefreshFocus();
});

test('stale evidence is hidden after a failed refresh', async () => {
  const device = openQueue();
  await reviewNext();
  device.answer(availableAnswer(response, { kind: 'failed', reason: 'error' }));
  await screen.findByText('Reports could not be loaded');
  expect(screen.queryByText('Old title')).toBeNull();
  screen.getByRole('button', { name: 'Try again' }).click();
  await waitFor(() => expect(device.refreshed()).toBe(1));
  device.answer(availableAnswer(response));
  await screen.findByText('1 open report');
  expect(screen.queryByText('Old title')).toBeNull();
  expect(device.mutated).toEqual([]);
});

test('a timed restriction names its duration and cancel leaves the report open', async () => {
  const device = openQueue();
  await reviewNext();
  (
    await screen.findByText(
      'Pause outgoing friend requests and recommendations for 7 days'
    )
  ).click();
  const dialog = within(
    await screen.findByRole('dialog', { name: /^Pause outgoing/ })
  );
  expect(
    dialog.getByRole('button', { name: 'Pause for 7 days' }).textContent
  ).toContain('Pause for 7 days');
  dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(device.mutated).toEqual([]);
  expect(screen.getByText('Old title').isConnected).toBe(true);
});

test('identical report subjects give only the selected report its own named decisions', async () => {
  const device = openQueue({ reports: [first, second] });
  const checkActions = (position: number) => {
    for (const action of [
      'Dismiss report',
      'Pause outgoing friend requests and recommendations for 7 days',
      'Clear space name',
    ]) {
      expect(screen.getAllByText(action)).toHaveLength(1);
      const button = screen.getByRole('button', {
        name: `${action}, report ${position}, Space name · Inappropriate content`,
      });
      expect(button.getAttribute('aria-disabled')).not.toBe('true');
      expect(button.textContent).toBe(action);
    }
  };
  const list = await screen.findByRole('button', { name: 'All reports' });
  list.focus();
  await reviewNext();
  checkActions(1);
  screen.getByRole('button', { name: 'Close' }).click();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /^Review next/ })
    )
  );
  list.click();
  (await screen.findByRole('button', { name: /^Review report 2/ })).click();
  await screen.findByText('Other title');
  expect(screen.queryByText('Old title')).toBeNull();
  checkActions(2);
  screen.getByRole('button', { name: /^Dismiss report, report 2,/ }).click();
  const dialog = await screen.findByRole('dialog', { name: 'Dismiss report' });
  expect(dialog.textContent).toContain('Reported account sam.');
  expect(device.mutated).toEqual([]);
  device.refuseWrites();
  within(dialog).getByRole('button', { name: 'Dismiss report' }).click();
  const failure = await screen.findByRole('alert');
  expect(failure.textContent).toContain("Couldn't close this report");
  const retry = within(screen.getByRole('dialog', { name: 'Dismiss report' }));
  expect(retry.getByText(/Reported account sam/)).toBeDefined();
  const dismiss = () => retry.getByRole('button', { name: 'Dismiss report' });
  expect(dismiss().hasAttribute('disabled')).toBe(false);
  expect(device.mutated).toEqual([
    {
      name: 'reviewReport',
      args: {
        reportId: second.id,
        reviewKey: second.review_key,
        decision: 'dismiss',
      },
    },
  ]);
  device.answer(availableAnswer({ reports: [first] }));
  await retry.findByText(/no longer available/);
  expect(dismiss().hasAttribute('disabled')).toBe(true);
  dismiss().click();
  expect(device.mutated).toHaveLength(1);
});
