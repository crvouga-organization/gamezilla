import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type { Director, Player } from '@libs/walkthrough-harness-ts/director';
import { type Line, square } from '@pkgs/experience-harness-ts/chess';

export async function playLine(
  d: Director,
  script: Line,
  { white, black }: { white: Player; black: Player }
) {
  const gameBoard = 'multiplayer-game';
  for (const [n, [from, to, san]] of script.moves.entries()) {
    const [actor, opponent] = n % 2 === 0 ? [white, black] : [black, white];
    const ply = n + 1;
    const moveId = `multiplayer-move-${ply}`;
    const side = actor === black ? 'black' : 'white';
    const board = actor.ui.get('multiplayer-board');
    const move = async () => {
      await board.tapAt(square(from, side));
      await board.tapAt(square(to, side));
    };
    const choice = san.split('=')[1]?.charAt(0).toLowerCase();
    if (choice)
      await d.step(
        [`promote-${ply}`, 'Promotion', actor.id],
        'Move the pawn to ' + to,
        'Only the moving player sees four promotion choices. The move is pending.',
        async () => {
          await move();
          for (const piece of ['q', 'r', 'b', 'n'])
            await actor.see('multiplayer-board-promotion-' + piece);
          await opponent.absent('multiplayer-board-promotion-q');
          await d.together(d.all, async (p) => p.absent(moveId));
        }
      );
    await d.step(
      [`move-${ply}`, actor === white ? 'White' : 'Black', actor.id],
      'Play ' + san + ' from ' + from + ' to ' + to,
      `${'Both move lists show ' + san + ' at ply '}${ply}`,
      async () => {
        if (choice) await actor.hit('multiplayer-board-promotion-' + choice);
        else await move();
        await d.together(d.all, async (p) => {
          await p.see(moveId, san);
          if (n + 1 < script.moves.length || script.ends === 'ongoing') {
            await p.attribute(gameBoard, 'data-outcome', 'ongoing');
            await p.attribute(gameBoard, 'data-can-move', String(actor !== p));
          }
        });
      }
    );
  }
  if (script.ends !== 'ongoing')
    await d.step(
      ['result', 'Draw', d.all],
      'Check the reason for the draw',
      'Both boards show an automatic draw by ' + script.ends,
      async () =>
        d.together(d.all, async (p) => {
          await p.attribute(gameBoard, 'data-outcome', 'draw');
          await p.see('multiplayer-announcement', script.ends);
          await p.absent('multiplayer-accept-draw');
        })
    );
}

export async function checkmate(
  d: Director,
  ids: string,
  white: Player,
  black: Player
) {
  const a = d.actor('A');
  const line: Line['moves'] = [
    ['f2', 'f3', 'f3'],
    ['e7', 'e5', 'e5'],
    ['g2', 'g4', 'g4'],
    ['d8', 'h4', 'Qh4#'],
  ];
  for (const [i, [from, to, san]] of line.entries()) {
    const p = i % 2 === 0 ? white : black;
    const side = p === white ? 'white' : 'black';
    await d.step(
      [`ply-${i + 1}`, 'Blitz', p.id],
      'Play ' + san + (i === 3 ? ' for checkmate' : ''),
      'All three boards receive ' + san,
      async () => {
        const board = p.ui.get('multiplayer-board');
        await board.tapAt(square(from, side));
        await board.tapAt(square(to, side));
        await d.together(ids, (q) => q.see(`multiplayer-move-${i + 1}`, san));
      }
    );
  }
  await d.step(
    ['result', 'Blitz', ids],
    'Review checkmate',
    'Black wins and the spectator sees the same completed game',
    async () => {
      await black.see('multiplayer-announcement', 'You won');
      await white.see('multiplayer-announcement', 'You lost');
      await d.actor('B').see('multiplayer-announcement');
      await d.together(ids, async (p) => {
        await p.attribute('multiplayer-game', 'data-outcome', 'black');
        await p.attribute('multiplayer-game', 'data-reason', 'checkmate');
        await p.attribute('multiplayer-game', 'data-can-move', 'false');
      });
      await d.actor('D').absent('multiplayer-game');
      await d.actor('D').absent(H.notificationsFriendRequestCard(a.handle));
    }
  );
}
