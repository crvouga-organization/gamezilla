import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });

async function studio(page: Page, memory: number) {
  await page.addInitScript((gb) => {
    Object.defineProperty(navigator, 'deviceMemory', { value: gb });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
  }, memory);
  await page.goto(
    '/iframe.html?id=screens-profile-avatar--soft&viewMode=story'
  );
  const preview = page.getByTestId('pet-preview');
  await expect(preview).toBeVisible();
  return preview.locator('[data-renderer]');
}

for (const [width, height, text] of [
  [320, 568, '100%'],
  [320, 568, '200%'],
  [390, 844, '100%'],
  [1440, 844, '100%'],
  [1440, 844, '200%'],
] as const) {
  test(`storybook integration: dinosaur studio keeps the preview, style and save in view at ${width}px with ${text} text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((size) => {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          document.documentElement.style.fontSize = size;
        },
        { once: true }
      );
    }, text);
    const model = await studio(page, 1);
    const save = page.getByTestId('profile-avatar-save');
    const bold = page.getByTestId('pet-style-bold');
    const category = page.getByTestId('pet-category');
    for (const target of [model, category, save]) {
      await expect(target).toBeInViewport({ ratio: 1 });
    }
    for (const style of ['soft', 'classic', 'bold']) {
      await expect(page.getByTestId('pet-style-' + style)).toBeInViewport({
        ratio: 1,
      });
    }
    await bold.tap();
    await expect(bold).toBeChecked();
    await expect(category).toHaveAccessibleName('Customize Style · Bold');
    await expect(save).toBeEnabled();
    await page.getByTestId('pet-tools').tap();
    await page.getByTestId('pet-undo').tap();
    await expect(save).toBeDisabled();
    await page.getByTestId('pet-redo').tap();
    await page.getByTestId('pet-tools').tap();
    await expect(bold).toBeChecked();
    for (const target of [model, bold, save]) {
      await expect(target).toBeInViewport({ ratio: 1 });
    }
    await category.press('Tab');
    await expect(bold).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('pet-style-classic')).toBeChecked();
    await expect(category).toHaveAccessibleName('Customize Style · Classic');
  });
}

test('storybook integration: dinosaur studio keeps the selected look available for retry after a failed save', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=screens-profile-avatar--save-failed&viewMode=story'
  );
  await page
    .locator('#storybook-root[data-story-ready="true"]')
    .waitFor({ state: 'attached' });
  const save = page.getByTestId('profile-avatar-save');
  const bold = page.getByTestId('pet-style-bold');
  const error = page.getByRole('alert');
  await expect(error).toContainText('Couldn’t save your dinosaur');
  await expect(bold).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.tap();
  await expect(error).toBeHidden();
  await expect(save).toBeDisabled();
  await expect(bold).toBeChecked();
});

test('storybook integration: dinosaur studio keeps zoom, poses and shape controls usable on a small low-memory phone', async ({
  page,
}) => {
  const model = await studio(page, 1);
  await expect(page.getByTestId('pet-preview')).toHaveAccessibleDescription(
    '2D preview · Tap to pet'
  );
  await expect(page.getByTestId('pet-mode')).toHaveText('Try 3D');
  await expect(model).toHaveAttribute('data-renderer', 'static');
  const drawing = model.locator('svg');
  await expect(drawing).toBeVisible();
  const before = await drawing.innerHTML();
  await page.getByTestId('pet-poses').tap();
  await page.getByTestId('pet-motion-wave').tap();
  await expect(page.getByTestId('pet-motion-wave')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(await drawing.innerHTML()).not.toBe(before);
  await page.getByTestId('pet-zoom-in').tap();
  await expect(model).toHaveAttribute('data-zoom', '1.2');
  await page.getByTestId('pet-reset-view').tap();
  await expect(model).toHaveAttribute('data-zoom', '1');
  await page.getByTestId('pet-poses').tap();
  await page.getByTestId('pet-category').tap();
  await page.getByTestId('pet-part-body').tap();
  const ember = page.getByTestId('pet-body-ember');
  await expect(ember).toBeInViewport({ ratio: 1 });
  await ember.tap();
  await expect(ember).toBeChecked();
  await page.getByTestId('pet-category').tap();
  await page.getByTestId('pet-part-features').tap();
  const spacing = page.getByTestId('pet-shape-eyeGap');
  await spacing.press('ArrowRight');
  await expect(spacing).toBeFocused();
  await expect(model).toBeInViewport({ ratio: 0.95 });
  await page.getByTestId('pet-tools').tap();
  await expect(page.getByTestId('pet-undo')).toBeEnabled();
});

test('storybook integration: dinosaur studio preserves a draft and pose on context loss and retries in 3D', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const model = await studio(page, 4);
  await expect(model).toHaveAttribute('data-renderer', '3d');
  const pet = page.getByTestId('pet-preview');
  await expect(pet).toHaveAccessibleDescription('Drag to turn · Tap to pet');
  await expect(model.locator('canvas')).toHaveAttribute('width', '320');
  await expect(model).toBeInViewport({ ratio: 0.95 });
  await page.getByTestId('pet-style-bold').tap();
  await page.getByTestId('pet-poses').tap();
  await page.getByTestId('pet-motion-dance').tap();
  await model.locator('canvas').dispatchEvent('webglcontextlost');
  await expect(pet).toHaveAccessibleDescription('3D unavailable · Tap to pet');
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'bold');
  await expect(model).toHaveAttribute('data-motion', 'dance');
  await page.getByTestId('pet-mode').tap();
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await expect(pet).toHaveAccessibleDescription('Drag to turn · Tap to pet');
  await expect(page.getByTestId('pet-preview')).toHaveAttribute(
    'data-style',
    'bold'
  );
  await page.getByTestId('pet-tools').tap();
  await page.getByTestId('pet-undo').tap();
  await expect(page.getByTestId('pet-preview')).toHaveAttribute(
    'data-style',
    'soft'
  );
});

test('storybook integration: dinosaur studio on a browser without WebGL offers a complete illustrated editor', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'WebGL2RenderingContext', {
      value: undefined,
    });
  });
  const model = await studio(page, 8);
  await expect(model).toHaveAttribute('data-renderer', 'static');
  await expect(page.getByTestId('pet-mode')).toHaveCount(0);
  await page.getByTestId('pet-style-bold').tap();
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'bold');
  await page.getByTestId('pet-tools').tap();
  await page.getByTestId('pet-undo').tap();
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'soft');
  await page.getByTestId('pet-preview').press('Enter');
  await expect(model).toHaveAttribute('data-motion', 'pet');
});

test('storybook integration: dinosaur studio keeps 3D and a working mode switch without OffscreenCanvas', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'OffscreenCanvas', { value: undefined });
  });
  const model = await studio(page, 8);
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await page.getByTestId('pet-mode').tap();
  await expect(model.locator('svg')).toBeVisible();
  await page.getByTestId('pet-mode').tap();
  await expect(model).toHaveAttribute('data-renderer', '3d');
});
