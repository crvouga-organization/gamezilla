import { expect } from '@playwright/test';
import { openWithE4AndE5 } from '@product/app-shell-harness/multiplayer-journey';
import type { Player } from '@product/walkthrough-harness/director';

export async function playOpening(a: Player, b: Player) {
  await openWithE4AndE5({
    act: (_, read) => read(a.ui),
    actAsGuest: (_, read) => read(b.ui),
  });
  const fen = await a.loc('multiplayer-game').getAttribute('data-fen');
  if (!fen?.includes('4p3/4P3')) throw Error('Missing e4 and e5');
  await b.attribute('multiplayer-game', 'data-fen', fen);
}

export async function seeMatchResult(
  p: Player,
  result: 'You won' | 'You lost',
  stakes?: 'casual'
) {
  await p.verify(result, async () => {
    const card = p
      .loc('multiplayer-announcement')
      .and(p.page.locator('[data-component="GameResultCard"]'));
    await expect(card).toBeVisible();
    await expect(card).toContainText(result);
    if (stakes === 'casual') {
      await expect(card.getByTestId('multiplayer-casual-result')).toContainText(
        'rating unchanged'
      );
      await p.absent('multiplayer-rating-change');
    }
    return card.innerText();
  });
}
