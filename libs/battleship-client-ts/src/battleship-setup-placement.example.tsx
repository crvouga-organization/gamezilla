import { expect } from 'storybook/test';
export async function checkSetupScreenOnPhone(
  root: HTMLElement
): Promise<void> {
  const find = (selector: string) => {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
  };
  const at = (id: string) => find(`[data-testid="game-session-${id}"]`);
  await expect(
    root.querySelector('[data-testid="game-session-create"]')
  ).toBeNull();
  await expect(at('setup-choose')).toBeEnabled();
  for (const id of ['setup-random', 'setup-choose']) {
    const label = at(id).firstElementChild;
    if (!label) throw new Error(`Missing the label of ${id}`);
    await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  }

  const grid = at('setup-grid').getBoundingClientRect();
  await expect(grid.width).toBeGreaterThan(0);
  await expect(grid.top).toBeGreaterThanOrEqual(0);
  await expect(grid.bottom).toBeLessThanOrEqual(
    at('setup-choose').getBoundingClientRect().top + 1
  );
  await expect(
    at('setup-choose').getBoundingClientRect().bottom
  ).toBeLessThanOrEqual(window.innerHeight + 1);
}
