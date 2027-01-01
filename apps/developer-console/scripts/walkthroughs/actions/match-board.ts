import { expect } from '@playwright/test';
import { openWithE4AndE5 } from '@product/app-shell-harness/multiplayer-journey';
import type { Player } from '@product/walkthrough-harness/director';

export async function seeSearchClock(p: Pick<Player, 'see'>, clock: string) {
  await p.see('multiplayer-waiting');
  await p.see('multiplayer-time-control', clock);
}

export async function seeWatchedSearch(p: Pick<Player, 'see' | 'hit'>) {
  await p.see('multiplayer-watching-search');
  await p.hit('multiplayer-search-details');
  await p.see(
    'multiplayer-search-observer',
    'Watching the host search for a Chess match.'
  );
}

export async function seeSearchRange(p: Pick<Player, 'see' | 'hit'>) {
  await p.hit('multiplayer-search-details');
  await p.see('multiplayer-waiting-range');
}

export async function seeOfflineSearch(
  p: Pick<Player, 'see' | 'hit'> & {
    loc(id: string): Pick<ReturnType<Player['loc']>, 'isVisible'>;
  }
) {
  await p.see('multiplayer-waiting-offline');
  const detail = 'multiplayer-search-disconnected';
  if (!(await p.loc(detail).isVisible()))
    await p.hit('multiplayer-search-details');
  await p.see(detail, 'Offline. Reconnect to check your match.');
}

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
