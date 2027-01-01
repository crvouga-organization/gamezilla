import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function open(
  page: Page,
  state: string,
  viewport: { width: number; height: number }
) {
  await page.setViewportSize(viewport);
  await page.goto(`/iframe.html?id=screens-privacy--${state}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  if (value === null) throw new Error('Required privacy content is missing');
  return value;
}

// regression: privacy-outcome-and-refusal-below-explanation
for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  for (const [state, task] of [
    ['deletion-needs-proof', 'delete'],
    ['deletion-offline', 'delete'],
    ['export-needs-proof', 'export'],
    ['export-offline', 'export'],
    ['download-needs-proof', 'download'],
  ] as const)
    test(`storybook integration: ${state} explains the failed choice in view at ${viewport.width}/dark`, async ({
      page,
    }) => {
      await open(page, state, viewport);
      const owner = task === 'delete' ? 'deletion' : 'export';
      const notice = page
        .getByTestId(`privacy-${owner}-task`)
        .getByTestId(`privacy-${task}-denial`);
      await expect(notice).toHaveCount(1);
      const denial = await box(notice);
      expect(denial.y).toBeGreaterThanOrEqual(0);
      expect(denial.y + denial.height).toBeLessThanOrEqual(viewport.height);
      await expect(page.getByTestId('privacy-delete-review')).toHaveCount(0);
      await expect(page.getByTestId('privacy-export-request')).toHaveCount(0);
      await expect(page.getByTestId('privacy-export-summary')).toHaveCount(0);
      if (state.endsWith('offline')) {
        await expect(notice).toContainText('nothing is saved to send later');
        await expect(notice.getByRole('button')).toHaveCount(0);
      } else {
        await expect(notice).toContainText('Nothing has changed yet.');
        await expect(
          notice.getByRole('button', { name: 'Sign in' })
        ).toBeEnabled();
      }
    });
  for (const state of [
    'deletion-confirmed',
    'deletion-confirmed-cancellation-complete',
  ])
    test(`storybook integration: ${state} receipt is complete in view at ${viewport.width}/dark`, async ({
      page,
    }) => {
      await open(page, state, viewport);
      const receipt = page
        .getByTestId('privacy-deletion-outcome')
        .locator('..');
      const bounds = await box(receipt);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      await expect(receipt).toContainText('Account deletion was confirmed.');
      await expect(receipt).toContainText('complete by Dec 2, 2026.');
      await expect(receipt).not.toContainText('You are signed out.');
      await expect(page.getByTestId('privacy-deletion-task')).toHaveCount(0);
      await expect(page.getByTestId('privacy-export-task')).toHaveCount(0);
      await expect(page.getByTestId('privacy-consequences')).toHaveCount(0);
      await expect(page.getByTestId('privacy-cancellation-outcome')).toHaveText(
        state.endsWith('cancellation-complete')
          ? 'Subscription cancellation has completed.'
          : 'Subscription cancellation is still being completed. Nothing more is needed from you.'
      );
    });
}

test('storybook integration: a personal export never offers deletion', async ({
  page,
}) => {
  await open(page, 'no-export', { width: 390, height: 844 });
  await expect(page.getByTestId('privacy-export-request')).toBeVisible();
  await expect(page.getByTestId('privacy-deletion-task')).toHaveCount(0);
  await expect(page.getByTestId('privacy-consequences')).toHaveCount(0);
  await open(page, 'export-owner-denied', { width: 390, height: 844 });
  await expect(page.getByTestId('privacy-export-owner-denial')).toBeVisible();
  await expect(page.getByTestId('privacy-export-request')).toHaveCount(0);
  await expect(page.getByTestId('privacy-delete-review')).toHaveCount(0);
});

test('storybook integration: deletion keeps the complete consequences and retention text beside review', async ({
  page,
}) => {
  await open(page, 'delete-account', { width: 390, height: 844 });
  await expect(page.getByTestId('privacy-export-task')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const deleteAction = await box(page.getByTestId('privacy-delete-review'));
  const explanation = page.getByTestId('privacy-consequences');
  const explanationBounds = await box(explanation);
  expect(deleteAction.y + deleteAction.height).toBeLessThan(
    explanationBounds.y
  );
  for (const words of [
    'including offline devices when they reconnect',
    'Signing in later starts a new account.',
    'will be erased within 30 days',
    'The remaining paid time and subscription credit are not refunded',
    'Any subscription payment taken after confirmed deletion will be refunded in full.',
    'for 7 years after payment',
    'Preserved information cannot restore a profile or be used to promote the product.',
  ])
    await expect(explanation).toContainText(words);
});

test('storybook integration: the applicable legal purpose remains beside the complete retention explanation', async ({
  page,
}) => {
  await open(page, 'legal-obligation', { width: 390, height: 844 });
  const notice = page
    .getByTestId('privacy-retention')
    .getByTestId('privacy-legal-obligation');
  await expect(notice).toContainText('Tax audit for fiscal year 2025');
  await expect(notice).toContainText('until the audit closes or by 2027-06-30');
  await expect(page.getByTestId('privacy-legal-obligation')).toHaveCount(1);
});

test('storybook integration: a retained device receipt does not infer current-account permissions', async ({
  page,
}) => {
  await open(page, 'receipt-with-current-account-actions', {
    width: 390,
    height: 844,
  });
  for (const task of ['export', 'delete', 'receipt']) {
    await expect(page.getByTestId(`privacy-open-${task}`)).toHaveAttribute(
      'href',
      `/profile/privacy?task=${task}`
    );
  }
  await expect(page.getByTestId('privacy-deletion-receipt')).toHaveCount(0);
  await expect(page.getByTestId('privacy-deletion-task')).toHaveCount(0);
  await expect(page.getByTestId('privacy-export-task')).toHaveCount(0);
  await open(page, 'export-with-previous-receipt', { width: 390, height: 844 });
  for (const id of [
    'privacy-export-request',
    'privacy-export-summary',
    'privacy-export-detail',
  ]) {
    await expect(page.getByTestId(id)).toHaveCount(1);
  }
  await expect(page.getByTestId('privacy-deletion-receipt')).toHaveCount(0);
  await expect(page.getByTestId('privacy-delete-review')).toHaveCount(0);
});

// regression: privacy-outcome-and-refusal-below-explanation
test('storybook integration: receiving a deletion receipt preserves confirm-first and its success acknowledgment', async ({
  page,
}) => {
  await open(page, 'confirm-then-receipt', { width: 390, height: 844 });
  await expect(page.getByTestId('privacy-deletion-outcome')).toHaveCount(0);
  const review = page.getByTestId('privacy-delete-review');
  await review.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await review.press('Enter');
  await expect(dialog).toContainText('This cannot be undone.');
  await expect(dialog).toContainText(
    'The remaining paid time and subscription credit are not refunded'
  );
  await expect(page.getByTestId('privacy-deletion-outcome')).toHaveCount(0);
  await page.getByTestId('privacy-delete-confirm').click();
  await expect(dialog).toContainText('Account deletion confirmed');
  await expect(page.getByTestId('privacy-deletion-outcome')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Deletion confirmed', exact: true })
  ).toBeFocused();
  await expect(page.getByTestId('privacy-deletion-outcome')).toHaveRole(
    'status'
  );
  await expect(page.getByTestId('privacy-deletion-outcome')).toContainText(
    'complete by Dec 2, 2026.'
  );
  await expect(page.getByTestId('privacy-delete-review')).toHaveCount(0);
  await expect(page.getByTestId('privacy-export-request')).toHaveCount(0);
});

for (const width of [390, 768, 1440]) {
  for (const [state, task] of [
    ['receipt-with-unavailable-actions', 'receipt'],
    ['access-needs-proof', 'export'],
    ['access-offline', 'export'],
    ['deletion-access-needs-proof', 'delete'],
    ['deletion-access-offline', 'delete'],
  ] as const)
    test(`storybook integration: ${state} shows the configured access choice at ${width}/dark`, async ({
      page,
    }) => {
      await open(page, state, { width, height: 900 });
      await expect(page.getByTestId('privacy-export-request')).toHaveCount(0);
      await expect(page.getByTestId('privacy-delete-review')).toHaveCount(0);
      for (const choice of ['export', 'delete']) {
        const id = `privacy-${choice}-access`;
        if (choice !== task) {
          await expect(page.getByTestId(id)).toHaveCount(0);
          continue;
        }
        await expect(page.getByTestId(id)).toBeVisible();
        if (state.endsWith('offline')) {
          await expect(page.getByTestId(id)).toContainText(
            'This choice needs a connection'
          );
          await expect(page.getByTestId(`${id}-action`)).toHaveCount(0);
        } else {
          await expect(page.getByTestId(`${id}-action`)).toHaveAccessibleName(
            'Sign in'
          );
        }
      }
      if (task === 'receipt')
        await expect(
          page.getByTestId('privacy-deletion-receipt')
        ).toContainText('Account deletion was confirmed.');
    });
}
