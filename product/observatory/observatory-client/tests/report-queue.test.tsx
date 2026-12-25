import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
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
function openQueue() {
  const device = scriptedEngine(availableAnswer(response));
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
  expect(dialog.textContent).toContain('Reported account bob');
  (await screen.findByText('Confirm decision')).click();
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
