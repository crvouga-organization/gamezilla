import { expect } from '@playwright/test';
import type { Director, Player } from '@product/walkthrough-harness/director';
import { seeMatchMove, seeSessionMove } from './board-moves';

const line = [
  'e2e3 a7a6 f1a6 g7g5 a6b7 b8a6 b7c8 g5g4',
  'd1g4 e7e6 g4e6 g8e7 e6a6 e7g6 a6a8 f8a3',
  'a8a3 c7c5 a3c5 d8g5 c5g5 h7h6 c8d7 e8f8',
  'g5h6 f8e7 h6h8 f7f6 h8f6 e7d7',
  'f6g6 d7c8',
];
export type Finish = 'table' | 'bare' | 'knight';
function square(p: Player, s: string) {
  return p.page.locator('button[data-square="' + s + '"]:visible').first();
}
async function play(p: Player, uci: string) {
  const from = square(p, uci.slice(0, 2)),
    to = square(p, uci.slice(2));
  await expect(from).toHaveAttribute('aria-disabled', 'false');
  await from.press('Enter');
  await expect(to).toHaveAccessibleName(/Legal destination/);
  await to.press('Enter');
}
async function exchange(d: Director, players: [Player, Player], kind: Finish) {
  let ply = 0;
  const seeMove = kind === 'table' ? seeSessionMove : seeMatchMove;
  for (const batch of line.slice(0, kind === 'knight' ? 4 : 5)) {
    await d.step(
      ['moves-' + String(ply + 1), 'Exchanges', d.all],
      'Play ' + batch,
      'Both move histories advance after each legal move',
      async () => {
        for (const uci of batch.split(' ')) {
          const current = players[ply % 2];
          if (!current) throw Error('No mover');
          await d.showMove();
          await play(current, uci);
          ply++;
          await d.together(d.all, (p) => seeMove(p, ply));
        }
      }
    );
  }
}
async function material(p: Player, knight: boolean) {
  await p.verify(
    knight ? 'Black has a king and knight' : 'Black has only the king',
    async () => {
      const men = p.page.locator(
        'button[data-square][aria-label*=", Black "]:visible'
      );
      await expect(men).toHaveCount(knight ? 2 : 1);
      await expect(square(p, knight ? 'd7' : 'c8')).toHaveAccessibleName(
        /Black king/i
      );
      if (knight)
        await expect(square(p, 'g6')).toHaveAccessibleName(/Black knight/i);
      await expect(square(p, knight ? 'f6' : 'g6')).toHaveAccessibleName(
        /White queen/i
      );
      return (
        await men.evaluateAll((nodes) =>
          nodes.map((n) => n.getAttribute('aria-label'))
        )
      ).join(' · ');
    }
  );
}
async function tableDraw(p: Player) {
  await p.verify(
    'White reaches the final ten seconds before the draw',
    async () => {
      const clock = p.loc('game-session-white-clock');
      await expect(clock).toContainText(/0:0[1-9]/, { timeout: 240000 });
      return clock.innerText();
    }
  );
  await p.see('game-result-close');
  await p.verify('The private result is a draw for both seats', async () => {
    const heading = p.page
      .getByText('The game was drawn', { exact: true })
      .first();
    await expect(heading).toBeVisible();
    return heading.innerText();
  });
}
export async function flag(
  d: Director,
  players: [Player, Player],
  kind: Finish
) {
  await exchange(d, players, kind);
  const knight = kind === 'knight';
  await d.step(
    ['material', 'Time control', d.all],
    'Compare the remaining pieces',
    knight
      ? 'Black still has a knight'
      : 'Black has only a king facing White’s queen and supporting pieces',
    () => d.together(d.all, (p) => material(p, knight))
  );
  await d.step(
    ['flag', 'Time control', players[0].id],
    'Let White’s clock expire',
    knight
      ? 'Black wins when White runs out of time'
      : 'Both players see a timeout draw because the bare king cannot mate',
    () =>
      d.together(d.all, async (p) => {
        if (kind === 'table') return tableDraw(p);
        await p.loc('game-result-close').waitFor({ timeout: 80000 });
        await p.see('game-result-close');

        await p.attribute(
          'multiplayer-game',
          'data-outcome',
          knight ? 'black' : 'draw'
        );
        await p.verify('Timeout explanation', async () => {
          const reason = p.page
            .getByText(
              knight
                ? /White ran out of time/i
                : /ran out of time.*cannot checkmate/i
            )
            .first();
          await expect(reason).toBeVisible();
          return reason.innerText();
        });
      })
  );
}
