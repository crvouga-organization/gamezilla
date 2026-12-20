import type { Director } from '@libs/walkthrough-harness-ts/director';
import { expect } from '@playwright/test';

export async function checkSeats(d: Director, id: string) {
  const key = await d
    .actor('A')
    .loc('multiplayer-game')
    .getAttribute('data-game-id');
  const seats = new Set<string>();
  await d.together(d.all, (p) =>
    p.verify('Same match and a unique seat', async () => {
      if (!key) throw Error('No game id');
      await expect(p.loc('multiplayer-game')).toHaveAttribute(
        'data-game-id',
        key
      );
      const seat =
        id === 'hearts' || id === 'quoridor-hill'
          ? await p.loc('multiplayer-colour').innerText()
          : await p.loc('multiplayer-seat-near').getAttribute('data-side');
      if (!seat || seats.has(seat))
        throw Error('Missing or duplicate seat ' + seat);
      seats.add(seat);
      return seat;
    })
  );
}
