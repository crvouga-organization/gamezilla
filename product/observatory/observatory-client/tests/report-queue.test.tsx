import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { cleanup, screen, waitFor, within } from '@solidjs/testing-library';
import { ReportQueue } from '../src/admin-dashboard-screen';
import { availableAnswer, scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const response = {
  reports: [
    {
      id: 'case-1',
      subject_id: 'bob',
      target_id: 'room',
      target_kind: 'space',
      reason: 'content',
      review_key: 'version-1',
      evidence: 'Old title',
      detail: null,
    },
  ],
};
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

test('removal requires confirmation and submits the displayed report version without copying the evidence', async () => {
  const device = openQueue();
  await screen.findByText('Old title');
  screen.getByText('Clear space name').click();
  expect(device.mutated).toEqual([]);
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Reported account bob.');
  within(dialog).getByRole('button', { name: 'Clear space name' }).click();
  await waitFor(() => expect(device.refreshed()).toBe(1));
  expect(device.mutated).toEqual([
    {
      name: 'reviewReport',
      args: { reportId: 'case-1', reviewKey: 'version-1', decision: 'remove' },
    },
  ]);
});

test('stale evidence is hidden after a failed refresh', async () => {
  const device = openQueue();
  await screen.findByText('Old title');
  device.answer(availableAnswer(response, { kind: 'failed', reason: 'error' }));
  await screen.findByText('Reports could not be loaded');
  expect(screen.queryByText('Old title')).toBeNull();
  expect(device.mutated).toEqual([]);
});

test('a timed restriction names its duration and cancel leaves the report open', async () => {
  const device = openQueue();
  (
    await screen.findByText(
      'Pause outgoing friend requests and recommendations for 7 days'
    )
  ).click();
  const dialog = within(await screen.findByRole('dialog'));
  expect(
    dialog.getByRole('button', { name: 'Pause for 7 days' }).textContent
  ).toContain('Pause for 7 days');
  dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(device.mutated).toEqual([]);
  expect(screen.getByText('Old title').isConnected).toBe(true);
});

test('identical report subjects still give each decision a distinct accessible name', async () => {
  const device = openQueue({
    reports: response.reports.concat(
      response.reports.map((row) => ({
        ...row,
        id: 'case-2',
        subject_id: 'sam',
        review_key: 'version-2',
        evidence: 'Other title',
      }))
    ),
  });
  await screen.findByText('Other title');
  for (const action of [
    'Dismiss report',
    'Pause outgoing friend requests and recommendations for 7 days',
    'Clear space name',
  ]) {
    for (const position of [1, 2]) {
      const button = screen.getByRole('button', {
        name: `${action}, report ${position}, Space name · Inappropriate content`,
      });
      expect(button.getAttribute('aria-disabled')).not.toBe('true');
      expect(button.textContent).toBe(action);
    }
  }
  screen.getByRole('button', { name: /^Dismiss report, report 2,/ }).click();
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Reported account sam.');
  expect(device.mutated).toEqual([]);
});
