import { cancellationFeedbackReportCommand } from '@product/billing-server/cancellation-feedback-report';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openBilling, subscribeToOffer } from './billing-actions';
import { cancelSubscription } from './portal-actions';

const REASON_LABELS: Readonly<Record<string, string>> = {
  '': 'Prefer not to say',
  price: 'Too expensive',
  'missing features': 'Missing features',
  'difficulty using the app': 'Difficult to use',
  'low usage': 'Not using it enough',
  'switching products': 'Using something else',
  other: 'Another reason',
};

async function openFeedback(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  if (await ui.get('billing-cancellation-feedback').isVisible()) return ui;
  if (!(await ui.get(Handles.billingScreen).isVisible()))
    await Promise.resolve(openBilling.act(s, actor));
  await ui.get('billing-feedback-open').tap();
  return ui;
}

export const shareCancellationFeedback = scenarioAction({
  name: 'shareCancellationFeedback',
  act: async (s, actor: string, reason: string, comment: string) => {
    const ui = await openFeedback(s, actor);
    await ui.get('billing-feedback-reason').tap();
    await ui
      .get(
        `billing-feedback-option-${reason === '' ? 'none' : reason.replaceAll(' ', '-')}`
      )
      .tap();
    await ui.get('billing-feedback-comment').clear();
    await ui.get('billing-feedback-comment').input(comment);
    await ui.get('billing-feedback-save').tap();
    await ui.get('billing-feedback-saved').expect.visible();
  },
});

export const setupCancellationFeedback = scenarioAction({
  name: 'setupCancellationFeedback',
  act: async (s, actor: string, reason: string, comment: string) => {
    const ui = await actorUi(s, actor);
    if (!(await ui.get(Handles.billingScreen).isVisible())) {
      await Promise.resolve(signInWithGoogle.act(s, actor));
      await Promise.resolve(openBilling.act(s, actor));
      await Promise.resolve(subscribeToOffer.act(s, actor));
      await Promise.resolve(cancelSubscription.act(s, actor));
    }
    await Promise.resolve(
      shareCancellationFeedback.act(s, actor, reason, comment)
    );
  },
});

export async function feedbackOffered(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  return (
    (await ui.get('billing-feedback-open').isVisible()) ||
    (await ui.get('billing-cancellation-feedback').isVisible())
  );
}

export async function feedbackShown(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  if (!(await ui.get('billing-cancellation-feedback').isVisible())) return null;
  const label = await ui.get('billing-feedback-reason').text();
  const reason = Object.entries(REASON_LABELS).find(([, value]) =>
    label?.includes(value)
  )?.[0];
  return {
    reason: reason ?? '',
    comment: (await ui.get('billing-feedback-comment').text()) ?? '',
    shared: await ui.get('billing-feedback-saved').isVisible(),
  };
}

export async function teamFeedback(s: ProductHarness, actor: string) {
  const account = await signedInAccountOf(s, actor);
  const { feedback: rows } = await cancellationFeedbackReportCommand(
    s.harness.serverSql.sqlClient,
    [
      '1970-01-01T00:00:00.000Z',
      new Date(s.session.ports.clock.now() + 1).toISOString(),
    ]
  );
  const row = rows.find((entry) => entry.account_id === account);
  return row === undefined
    ? { reason: '', comment: '', shared: false }
    : { reason: row.reason, comment: row.comment, shared: true };
}

export const showSavedCancellationFeedback = scenarioAction({
  name: 'showSavedCancellationFeedback',
  act: async (s, actor: string) => {
    await openFeedback(s, actor);
    await pollUntil(
      s,
      async () => ((await feedbackShown(s, actor))?.shared ? true : null),
      { maxMs: 30_000, description: 'saved cancellation feedback' }
    );
  },
});
