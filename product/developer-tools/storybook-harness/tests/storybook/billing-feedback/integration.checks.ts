import { expect, test } from '../../../storybook/browser-test';

test('storybook integration: cancellation feedback keeps the selected text across phone and desktop layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/iframe.html?id=screens-billing--canceling&viewMode=story');
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const launcher = page.getByRole('button', { name: 'Give feedback' });
  await launcher.click();
  const sheet = page.getByRole('dialog');
  const reason = sheet.getByTestId('billing-feedback-reason');
  await reason.click();
  await page.getByTestId('billing-feedback-option-price').click();
  const comment = sheet.getByRole('textbox', { name: /Comment/ });
  await comment.fill('Returning in 2026');
  await comment.press('Shift+ArrowLeft');
  for (const [width, mode] of [
    [1440, 'wide'],
    [390, 'compact'],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('[data-screen="billing"]')).toHaveAttribute(
      'data-mode',
      mode
    );
    await expect(comment).toBeFocused();
    await expect(comment).toHaveValue('Returning in 2026');
    await expect(comment).toHaveJSProperty('selectionDirection', 'backward');
    await expect(reason).toContainText('Too expensive');
  }
  await page.keyboard.type('7');
  await expect(comment).toHaveValue('Returning in 2027');
  await sheet.getByRole('button', { name: 'Save feedback' }).click();
  const done = sheet.getByRole('button', { name: 'Done' });
  await expect(done).toBeFocused();
  await done.click();
  await expect(launcher).toBeFocused();
});
