import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Player } from '@product/walkthrough-harness/director';

export async function findWin(d: Director, winner: Player) {
  await d.step(
    ['find-win', 'My games and stats', winner.id],
    'Search for Connect Four losses, then wins',
    'Only the second search shows the game just played',
    async () => {
      if (await winner.loc('game-result-close').isVisible())
        await winner.hit('game-result-close');
      await winner.hit(
        H.spaceClose,
        H.tabProfile,
        'profile-tabs-matches',
        'open-personal-history'
      );
      await winner.see('personal-result', 'Won');
      await winner.ui.get('personal-search').input('connect lost');
      await winner.absent('personal-result');
      await winner.ui.get('personal-search').input('connect won');
      await winner.see('personal-result', 'Won');
    }
  );
}
