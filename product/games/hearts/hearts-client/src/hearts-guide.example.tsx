import { expect, userEvent, within } from 'storybook/test';

function uncovered(element: Element) {
  const { top, bottom, left, width, height } = element.getBoundingClientRect();
  const doc = element.ownerDocument;
  return (
    width > 0 &&
    height > 0 &&
    [top + 2, bottom - 2].every((y) =>
      element.contains(doc.elementFromPoint(left + width / 2, y))
    )
  );
}

export async function playHeartsGuide(
  canvasElement: HTMLElement,
  phase: 'trick' | 'passing'
) {
  const canvas = within(canvasElement);
  const summary = (await canvas.findByText('Table guide')).closest('summary');
  if (!summary) throw new Error('Missing Table guide disclosure');
  const board = canvas.getByTestId('game-session-board');
  const hand = within(board).getByRole('toolbar');
  const cards = hand.querySelectorAll('button[data-card]');
  await expect(cards).toHaveLength(phase === 'passing' ? 13 : 12);
  const action =
    phase === 'passing'
      ? canvas.getByTestId('game-session-board-pass')
      : board.querySelector('[data-trick-pile]');
  if (!action) throw new Error('Missing Hearts table action');
  const resign = canvas.getByRole('button', { name: 'Resign' });
  const layout = () =>
    [board, hand, action, resign].map((el) => el.getBoundingClientRect().toJSON());
  const before = layout();
  await expect(uncovered(summary)).toBe(true);
  await userEvent.click(summary);
  const notes = canvas.getByRole('region', { name: 'Table guide' });
  await expect(notes).toHaveAttribute('tabindex', '0');
  const first = notes.querySelector('p');
  if (!first) throw new Error('Missing Hearts guide explanation');
  if (phase === 'trick') {
    await expect(first).toHaveTextContent('Jack of diamonds is winning');
    await expect(first).toHaveTextContent('-9 points so far');
  }
  const text = first.getBoundingClientRect();
  const region = notes.getBoundingClientRect();
  await expect(text.top).toBeGreaterThanOrEqual(region.top);
  await expect(text.bottom).toBeLessThanOrEqual(region.bottom);
  await expect(uncovered(first)).toBe(true);
  await expect(uncovered(summary)).toBe(true);
  await expect([action, resign, ...cards].every(uncovered)).toBe(true);
  await expect(layout()).toEqual(before);
  if (phase === 'passing') {
    await userEvent.click(summary);
    await expect(notes).not.toBeVisible();
    await expect(layout()).toEqual(before);
  }
}
