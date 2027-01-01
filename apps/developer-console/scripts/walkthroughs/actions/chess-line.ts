import { type Line, square } from '@product/experience-harness/chess';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Player } from '@product/walkthrough-harness/director';
import { noMatchMove, seeMatchMove } from './board-moves';

const confirm = H.multiplayerBoard + '-confirm';

async function previewPawn(player: Player, move: 'd4' | 'e4' | 'e5') {
  const side = move === 'e5' ? 'black' : 'white';
  const from = move === 'e5' ? 'e7' : move === 'e4' ? 'e2' : 'd2';
  await player.attribute('multiplayer-game', 'data-can-move', 'true');
  await player.see(H.multiplayerBoard);
  const board = player.ui.get(H.multiplayerBoard);
  await board.tapAt(square(from, side));
  await board.tapAt(square(move, side));
  await player.see(confirm);
}

export async function confirmDailyPawn(player: Player, move: 'e4' | 'e5') {
  await previewPawn(player, move);
  await player.hit(confirm);
}

export async function dailyOpening(d: Director, white: Player, black: Player) {
  await d.step(
    ['preview', 'Daily game', white.id],
    'Try d4 without confirming',
    'Only White can confirm or cancel. Black still sees the starting position.',
    async () => {
      const start = await black
        .loc('multiplayer-game')
        .getAttribute('data-fen');
      if (!start) throw Error('Missing daily starting position');
      await previewPawn(white, 'd4');
      await white.see(H.multiplayerBoard + '-cancel');
      await black.absent(confirm);
      await noMatchMove(black, 1);
      await black.attribute('multiplayer-game', 'data-fen', start);
      await black.attribute('multiplayer-game', 'data-can-move', 'false');
    }
  );
  await d.step(
    ['opening', 'Opening', white.id + black.id],
    'Cancel d4, confirm e4 and reply with e5',
    'Both players see only the two confirmed moves in order',
    async () => {
      await white.hit(H.multiplayerBoard + '-cancel');
      await white.absent(confirm);
      await confirmDailyPawn(white, 'e4');
      await seeMatchMove(black, 1, 'e4');
      await confirmDailyPawn(black, 'e5');
      await d.together(d.all, async (player) => {
        await seeMatchMove(player, 1, 'e4');
        await seeMatchMove(player, 2, 'e5');
      });
    }
  );
}

const gameBoard = 'multiplayer-game';

export async function playLine(
  d: Director,
  script: Line,
  { white, black }: { white: Player; black: Player }
) {
  for (const [n, [from, to, san]] of script.moves.entries()) {
    const [actor, opponent] = n % 2 === 0 ? [white, black] : [black, white];
    const ply = n + 1;
    const drawing = ply === script.moves.length && script.ends !== 'ongoing';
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
          await d.together(d.all, (p) => noMatchMove(p, ply));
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
          if (drawing) await p.see('game-result-close');
          await seeMatchMove(p, ply, san);
          if (!drawing) {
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
      ['ply-' + (i + 1), 'Blitz', p.id],
      'Play ' + san + (i === 3 ? ' for checkmate' : ''),
      'All three boards receive ' + san,
      async () => {
        const board = p.ui.get('multiplayer-board');
        await board.tapAt(square(from, side));
        await board.tapAt(square(to, side));
        await d.together(ids, (q) => seeMatchMove(q, i + 1, san));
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
