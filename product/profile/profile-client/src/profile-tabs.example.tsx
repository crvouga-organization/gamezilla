import { expect, userEvent, within } from 'storybook/test';
import type { ProfileTabKey } from './social-profile-tabs-view';

type ProfileCanvas = { readonly canvasElement: HTMLElement };

export async function expectProfileTab(
  canvasElement: HTMLElement,
  name: Capitalize<ProfileTabKey>
) {
  const tabs = within(within(canvasElement).getByTestId('profile-tabs'));
  const tab = await tabs.findByRole('tab', { name, selected: true });
  await canvasElement.ownerDocument.fonts.ready;
  const row = tabs
    .getByRole('tablist', { name: 'Profile sections' })
    .getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  await expect(rect.width).toBeGreaterThanOrEqual(44);
  await expect(rect.height).toBeGreaterThanOrEqual(44);
  await expect(rect.left).toBeGreaterThanOrEqual(row.left - 0.5);
  await expect(rect.right).toBeLessThanOrEqual(row.right + 0.5);
}

export async function checkProfileTabScroll({ canvasElement }: ProfileCanvas) {
  const canvas = within(canvasElement);
  const tabs = await canvas.findByRole('tablist', {
    name: 'Profile sections',
  });
  const page = tabs.closest('[data-component="ScreenBodyScroll"]');
  if (!page) throw new Error('Missing profile scroller');
  await document.fonts.ready;
  page.scrollTop +=
    tabs.getBoundingClientRect().top - page.getBoundingClientRect().top - 12;
  const offset = page.scrollTop;
  const top = tabs.getBoundingClientRect().top;
  await expect(offset).toBeGreaterThan(0);
  for (const name of ['Stats', 'Friends', 'Matches', 'Activity'] as const) {
    await userEvent.click(canvas.getByRole('tab', { name }));
    await expectProfileTab(canvasElement, name);
    await expect(page.scrollTop).toBe(offset);
    await expect(tabs.getBoundingClientRect().top).toBe(top);
  }
}
