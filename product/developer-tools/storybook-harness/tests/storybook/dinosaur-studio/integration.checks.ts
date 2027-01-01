import { getBreakpoint } from '@platform/ui-shared/breakpoints';
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });

async function studio(page: Page, memory: number, story = 'soft') {
  await page.addInitScript((gb) => {
    Object.defineProperty(navigator, 'deviceMemory', { value: gb });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
  }, memory);
  await page.goto(
    `/iframe.html?id=screens-profile-avatar--${story}&viewMode=story`
  );
  const preview = page.getByTestId('pet-preview');
  await expect(preview).toBeVisible();
  return preview.locator('[data-renderer]');
}

async function resizeStudio(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await expect(page.locator('[data-screen="avatar-editor"]')).toHaveAttribute(
    'data-mode',
    getBreakpoint(width) === 'desktop' ? 'wide' : 'compact'
  );
}

test('storybook integration: dinosaur studio keeps an explicit 2D preview and the selected feature across rotation and resize', async ({
  page,
}) => {
  const model = await studio(page, 8, 'ready');
  const preview = page.getByTestId('pet-preview');
  const mode = page.getByTestId('pet-mode');
  const bold = page.getByTestId('pet-style-bold');
  const save = page.getByTestId('profile-avatar-save');
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await mode.tap();
  await expect(mode).toHaveText('Try 3D');
  await expect(save).toBeDisabled();
  await bold.tap();
  for (const [width, height] of [
    [1440, 844],
    [320, 568],
  ] as const) {
    await resizeStudio(page, width, height);
    await expect(mode).toHaveText('Try 3D');
    await expect(preview).toHaveAccessibleDescription(
      '2D preview · Tap to pet'
    );
    await expect(model).toHaveAttribute('data-renderer', 'static');
    await expect(model.locator('svg')).toHaveAttribute('data-style', 'bold');
    await expect(bold).toBeChecked();
    await expect(bold).toBeFocused();
    await expect(save).toBeEnabled();
  }
  const category = page.getByTestId('pet-category');
  await category.tap();
  await page.getByTestId('pet-part-body').tap();
  const ember = page.getByTestId('pet-body-ember');
  await ember.tap();
  await resizeStudio(page, 1024, 768);
  await expect(category).toHaveAccessibleName('Customize Body · Ember');
  await expect(ember).toBeChecked();
  await expect(ember).toBeFocused();
  await expect(mode).toHaveText('Try 3D');
  await mode.tap();
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await resizeStudio(page, 768, 1024);
  await expect(ember).toBeChecked();
  await expect(preview).toHaveAccessibleDescription(
    'Drag to turn · Tap to pet'
  );
  await expect(mode).toHaveText('Use 2D');
  await expect(mode).toBeFocused();
  await mode.blur();
  await expect(mode).not.toBeFocused();
});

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
  await resizeStudio(page, 1440, 844);
  await expect(error).toContainText('Couldn’t save your dinosaur');
  await expect(save).toBeEnabled();
  await resizeStudio(page, 320, 568);
  await expect(bold).toBeChecked();
  await expect(error).toBeVisible();
  await save.tap();
  await expect(error).toBeHidden();
  await expect(save).toBeDisabled();
  await expect(bold).toBeChecked();
});

test('storybook integration: opting into 3D on a low-memory phone lasts only for the open draft', async ({
  page,
}) => {
  const model = await studio(page, 1);
  const mode = page.getByTestId('pet-mode');
  await expect(mode).toHaveText('Try 3D');
  await mode.tap();
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await resizeStudio(page, 1440, 844);
  await expect(model).toHaveAttribute('data-renderer', '3d');
  await expect(mode).toHaveText('Use 2D');
  await page.reload();
  await expect(mode).toHaveText('Try 3D');
  await expect(model).toHaveAttribute('data-renderer', 'static');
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
  await resizeStudio(page, 1440, 844);
  await expect(pet).toHaveAccessibleDescription('3D unavailable · Tap to pet');
  await expect(page.getByTestId('pet-mode')).toHaveText('Try 3D');
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'bold');
  await expect(model).toHaveAttribute('data-motion', 'dance');
  await expect(page.getByTestId('pet-motion-dance')).toBeVisible();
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
  await resizeStudio(page, 1024, 768);
  await expect(page.getByTestId('pet-mode')).toHaveCount(0);
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'bold');
  await page.getByTestId('pet-tools').tap();
  await page.getByTestId('pet-undo').tap();
  await expect(model.locator('svg')).toHaveAttribute('data-style', 'soft');
  await page.getByTestId('pet-preview').press('Enter');
  await expect(model).toHaveAttribute('data-motion', 'pet');
  const name = page.getByRole('textbox', { name: 'Dinosaur name' });
  await name.fill('Mio');
  await name.press('ArrowLeft');
  await resizeStudio(page, 320, 568);
  await expect(name).toBeFocused();
  await page.keyboard.type('l');
  await expect(name).toHaveValue('Milo');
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
