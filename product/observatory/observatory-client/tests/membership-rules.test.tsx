import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { MembershipRulesPanel } from '../src/admin-dashboard-screen';
import { availableAnswer, scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const current = {
  revision: 2,
  decisions: [
    {
      action: 'puzzle.hint.use',
      allowed: true,
      policyVersion: '1',
      source: 'account',
      revision: 2,
      remaining: 3,
      limit: 4,
    },
  ],
  settings: { 'puzzle.hint.use': { value: 4 } },
  history: [
    {
      revision: 2,
      reason: 'Spring',
      changedBy: 'sam',
      createdAt: '2026-04-01T00:00:00Z',
    },
    {
      revision: 1,
      reason: 'Winter',
      changedBy: 'bob',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
};
const replacement = { 'spaces:hosted': { value: null } };

function openPanel() {
  const device = scriptedEngine(availableAnswer(current));
  renderWithI18n(() => (
    <device.Provider>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <TaskSession>
          <MembershipRulesPanel />
        </TaskSession>
      </TaskContext>
    </device.Provider>
  ));
  const toggle = screen.getByRole('button', { name: /Membership rules/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.click();
  return device;
}

async function click(name: string) {
  (await screen.findByRole('button', { name })).click();
}

async function edit(name: string, value: string) {
  fireEvent.input(await screen.findByRole('textbox', { name }), {
    target: { value },
  });
}

test('a blank account never inspects global rules, and an account replacement requires review and a reason', async () => {
  const device = openPanel();
  await edit('Account ID', '   ');
  await click('Inspect account');
  expect(device.asked).toEqual([]);
  await edit('Account ID', '  alice  ');
  await click('Inspect account');
  await edit('Rules (JSON)', JSON.stringify(replacement));
  expect(device.asked).toEqual([
    { name: 'membershipRulePreview', params: { accountId: 'alice' } },
  ]);
  await click('Review changes');
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Account alice');
  expect(dialog.textContent).toContain('puzzle.hint.use');
  expect(dialog.textContent).toContain('spaces:hosted');
  await edit('Reason for change', '   ');
  within(dialog).getByRole('button', { name: 'Publish rules' }).click();
  expect(device.mutated).toEqual([]);
  await edit('Reason for change', '  Remove hosting limit  ');
  await click('Publish rules');
  await screen.findByText('Membership rules saved');
  expect(device.mutated).toEqual([
    {
      name: 'publishMembershipRules',
      args: {
        accountId: 'alice',
        expectedRevision: 2,
        reason: 'Remove hosting limit',
        change: { rules: replacement },
      },
    },
  ]);
  expect(device.refreshed()).toBe(1);
});

test('rejects malformed JSON, unknown keys and invalid values before review', async () => {
  const device = openPanel();
  await click('Inspect global rules');
  for (const text of [
    '{',
    '{"admin:access":{"value":true}}',
    '{"spaces:hosted":{"value":-1}}',
  ]) {
    await edit('Rules (JSON)', text);
    await click('Review changes');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen
        .getByRole('textbox', { name: 'Rules (JSON)' })
        .getAttribute('aria-invalid')
    ).toBe('true');
  }
  expect(device.mutated).toEqual([]);
});

test('only explicit global inspection sends null and restore publishes the selected revision after confirmation', async () => {
  const device = openPanel();
  await click('Inspect global rules');
  await click('Revision history');
  expect(device.asked).toEqual([
    { name: 'membershipRulePreview', params: { accountId: null } },
  ]);
  expect(
    screen.queryByRole('button', { name: 'Restore revision 2' })
  ).toBeNull();
  await click('Restore revision 1');
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Global rules');
  expect(dialog.textContent).toContain('Winter');
  expect(dialog.textContent).toContain('bob');
  expect(device.mutated).toEqual([]);
  await edit('Reason for change', 'Undo spring changes');
  await click('Restore rules');
  await screen.findByText('Membership rules saved');
  expect(device.mutated).toEqual([
    {
      name: 'publishMembershipRules',
      args: {
        accountId: null,
        expectedRevision: 2,
        reason: 'Undo spring changes',
        change: { restoreRevision: 1 },
      },
    },
  ]);
});

test('a refused publish keeps the draft and reason through refresh, and a newer revision needs a fresh review', async () => {
  const device = openPanel();
  device.refuseWrites();
  await click('Inspect global rules');
  await edit('Rules (JSON)', '{}');
  await click('Review changes');
  await edit('Reason for change', 'Reset');
  await click('Publish rules');
  await screen.findByText("Couldn't save membership rules");
  await click('Cancel');
  device.answer(availableAnswer(current, { kind: 'failed', reason: 'error' }));
  await screen.findByText('Membership rules could not be loaded');
  await click('Try again');
  device.answer(availableAnswer(current));
  await screen.findByDisplayValue('{}');
  await click('Review changes');
  await screen.findByDisplayValue('Reset');
  device.answer(availableAnswer({ ...current, revision: 3 }));
  await waitFor(() =>
    expect(screen.getByRole('dialog').textContent).toContain(
      'Review the latest rules'
    )
  );
  await click('Publish rules');
  expect(device.mutated).toHaveLength(1);
});

test('current access shows the remaining allowance for an inspected account', async () => {
  openPanel();
  await edit('Account ID', 'alice');
  await click('Inspect account');
  await click('Current access');
  expect((await screen.findByText(/"remaining": 3/)).textContent).toContain(
    'puzzle.hint.use'
  );
});
