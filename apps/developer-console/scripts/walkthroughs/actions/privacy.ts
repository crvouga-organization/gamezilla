import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director } from '@product/walkthrough-harness/director';

export async function dataReview(d: Director, task: 'export' | 'delete') {
  const a = d.actor('A');
  await d.step(
    ['data', 'Privacy', 'A'],
    task === 'export' ? 'Open Export your data' : 'Open Delete account',
    task === 'export'
      ? 'The signed-in owner can request a copy without encountering deletion'
      : 'The owner sees the consequences before opening the confirmation',
    async () => {
      await a.goto('/profile/privacy');
      await a.hit(`privacy-open-${task}`);
      if (task === 'export') {
        await a.see('privacy-export-request');
        await a.absent('privacy-deletion-task');
      } else {
        await a.see('privacy-delete-review');
        await a.see('privacy-consequences');
        await a.absent('privacy-delete-confirm');
        await a.absent('privacy-export-task');
      }
    }
  );
  return a;
}

export async function accountPrivacyChoices(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['export', 'Account', 'A'],
    'Choose Export your data in Account',
    'Only export is offered and Back returns to Account',
    async () => {
      await a.goto('/more/account');
      await a.hit('account-privacy');
      await a.see('privacy-export-task');
      await a.absent('privacy-deletion-task');
      await a.absent('privacy-consequences');
      await a.hit(H.navBack);
      await a.see('account-privacy');
    }
  );
  await d.step(
    ['deletion', 'Account', 'A'],
    'Choose Delete account and go back without confirming',
    'Consequences are visible before confirmation and Back returns to Account',
    async () => {
      await a.hit('account-delete');
      await a.see('privacy-deletion-task');
      await a.see('privacy-consequences');
      await a.absent('privacy-export-task');
      await a.absent('privacy-delete-confirm');
      await a.hit(H.navBack);
      await a.see('account-delete');
    }
  );
}
