import { expect } from 'bun:test';
import {
  exportDetailCategories,
  parseExportDetail,
} from '@product/account-privacy-harness/export-detail';
import {
  confirmDeletion,
  openPrivacy,
  requestExport,
  reviewDeletion,
} from '@product/account-privacy-harness/privacy-actions';
import {
  downloadedExport,
  privacyStatus,
} from '@product/account-privacy-harness/privacy-reads';
import { completeExport } from '@product/account-privacy-harness/retention-jobs';
import {
  cancellationPending,
  pauseCancellation,
  resumeCancellation,
  subscriptionCannotRenew,
} from '@product/billing-harness/account-privacy';
import { openBilling } from '@product/billing-harness/billing-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import { restartApp } from '@product/test-world-harness/actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import {
  backToTabs,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import { existing } from './journey-account';
import { type Device, device } from './journey-app';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';
import { checkout } from './journey-subscription-return';

async function readCopy(d: Device, account: string) {
  const data = await d.w.s.until((s) => downloadedExport(s, d.id), {
    pred: (x) => x !== null,
    maxMs: 10000,
  });
  if (!data) throw new Error('No personal data downloaded');
  const elapsed = Date.parse(data.ready_at) - Date.parse(data.requested_at);
  expect(elapsed).toBeGreaterThanOrEqual(0);
  expect(elapsed).toBeLessThanOrEqual(86400000);
  expect(data.export_summary).toContain('Personal data');
  const detail = parseExportDetail(data.export_detail);
  expect(detail['accountId']).toBe(account);
  const categories = exportDetailCategories(detail);
  for (const name of [
    'profile',
    'account and devices',
    'friends and requests',
    'spaces',
    'game history and preferences',
    'puzzle progress and preferences',
    'notifications',
    'payments and subscription',
    'usage',
  ])
    expect(categories[name], name).toBeDefined();
  expect(categories['profile']).toContainEqual(
    expect.objectContaining({ username: 'alicia_harbor' })
  );
}
export function exportSteps(d: Device, account: string): Transition[] {
  const w = d.w;
  return [
    via('Opens Settings', 'App: Settings', async () => {
      await w.s.apply(openSettings, d.id);
      await d.see(H.settingsBilling);
    }),
    via('Opens account privacy', 'App: Privacy', async () => {
      await w.s.apply(openPrivacy, d.id, 'export');
      await d.see('privacy-export-request');
    }),
    via(
      'Requests an export with recent proof online',
      'Privacy: Preparing an export',
      async () => {
        await w.s.apply(requestExport, d.id);
        expect((await privacyStatus(d.s, account)).exportStage).toBe(
          'Preparing'
        );
      }
    ),
    via(
      'The complete export becomes ready within twenty-four hours',
      'Privacy: Export ready',
      async () => {
        await w.s.apply(completeExport, d.id);
        await d.see('privacy-export-ready');
        expect((await privacyStatus(d.s, account)).exportStage).toBe('Ready');
      }
    ),
    via(
      'Downloads the owned export with recent proof online',
      'Privacy: Export downloaded',
      async () => {
        await readCopy(d, account);
      }
    ),
    via('Returns to account privacy', 'Privacy: Account privacy', async () => {
      await w.s.apply(openPrivacy, d.id, 'delete');
      await d.see('privacy-delete-review');
    }),
  ];
}
function deleteWithPendingSubscription(
  d: Device,
  account: string
): Transition[] {
  const w = d.w;
  return [
    via(
      'Requests deletion with recent proof online',
      'Privacy: Confirming deletion',
      async () => {
        await w.s.apply(pauseCancellation);
        await w.s.apply(reviewDeletion, d.id);
        await d.see('privacy-delete-confirm');
      }
    ),
    via(
      'Confirms permanent account deletion',
      'Privacy: Deleting the account',
      async () => {
        await w.s.apply(confirmDeletion, d.id);
        await d.text('privacy-deletion-outcome', 'complete by');
      }
    ),
    via(
      'AccountDeletionConfirmed',
      ['Identity: Deleted account', 'Privacy: Deletion confirmed'],
      async () => {
        expect((await privacyStatus(d.s, account)).eraseBy).not.toBeNull();
        expect(await signedInAccountOf(d.s, d.id)).toBeNull();
        expect(await downloadedExport(d.s, d.id)).toBeNull();
      }
    ),
    via(
      'Subscription cancellation remains pending',
      'Privacy: Cancellation pending',
      async () => {
        await d.text('privacy-cancellation-outcome', 'still being completed');
        expect(await cancellationPending(d.s, account)).toBe(true);
      }
    ),
  ];
}

export async function closeAccount(w: AppWorld): Promise<Path> {
  const { steps, d, account } = await existing(w);
  let fresh = d;
  return {
    steps: [
      ...steps,
      via('Opens Settings', 'App: Settings', async () => {
        await w.s.apply(openBilling, d.id);
        for (const step of checkout(d)) await step[2]();
        await w.s.apply(backToTabs, d.id);
        await w.s.apply(openSettings, d.id);
        await d.see(H.settingsBilling);
      }),
      ...exportSteps(d, account).slice(1),
      ...deleteWithPendingSubscription(d, account),
      via(
        'Subscription cancellation completes',
        'Privacy: Cancellation complete',
        async () => {
          await w.s.apply(resumeCancellation);
          await w.s.until((s) => subscriptionCannotRenew(s, account), {
            maxMs: 30000,
            pred: (x) => x,
          });
          expect(await cancellationPending(d.s, account)).toBe(false);
        }
      ),
      via(
        'Opens the app as a new guest',
        ['Identity: Guest', 'App: Spaces'],
        async () => {
          await w.s.apply(restartApp, d.id);
          fresh = await device(w);
          await fresh.guest();
          await w.s.apply(backToTabs, d.id);
          await fresh.tab(H.tabSpaces);
          await fresh.see(H.spaceStart);
        }
      ),
    ],
    ends: {
      'Identity: Guest': async () => {
        await fresh.guest();
        expect(await signedInAccountOf(d.s, 'alicia')).toBeNull();
      },
      'Spaces: Lobby': async () => {
        await fresh.see(H.spaceStart);
        expect(await subscriptionCannotRenew(d.s, account)).toBe(true);
      },
    },
  };
}
