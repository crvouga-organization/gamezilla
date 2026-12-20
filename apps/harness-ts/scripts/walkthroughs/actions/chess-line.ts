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
    const moveId = 'multiplayer-move-' + ply;
    const side = actor === black ? 'black' : 'white';
    const board = actor.ui.get('multiplayer-board');
    const move = async () => {
      await board.tapAt(square(from, side));
      await board.tapAt(square(to, side));
    };
    const choice = san.split('=')[1]?.charAt(0).toLowerCase();
    if (choice)
      await d.step(
        ['promote-' + ply, 'Promotion', actor.id],
        'Move the pawn to ' + to,
        'Only the moving player sees four promotion choices. The move is pending.',
        async () => {
          await move();
          for (const piece of ['q', 'r', 'b', 'n'])
            await actor.see('multiplayer-board-promotion-' + piece);
          await opponent.absent('multiplayer-board-promotion-q');
          await d.together(d.all, (p) => p.absent(moveId));
        }
      );
    await d.step(
      ['move-' + ply, actor === white ? 'White' : 'Black', actor.id],
      'Play ' + san + ' from ' + from + ' to ' + to,
      'Both move lists show ' + san + ' at ply ' + ply,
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
      () =>
        d.together(d.all, async (p) => {
          await p.attribute(gameBoard, 'data-outcome', 'draw');
          await p.see('multiplayer-announcement', script.ends);
          await p.absent('multiplayer-accept-draw');
        })
    );
}
