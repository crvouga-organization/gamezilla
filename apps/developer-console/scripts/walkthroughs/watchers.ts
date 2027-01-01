import {
  PLAY_E4,
  PLAY_E5,
} from '@product/app-shell-harness/multiplayer-journey';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import {
  noMatchMove,
  seeMatchMove,
  selectMatchMove,
} from './actions/board-moves';
import { formMatch, join, queue } from './actions/play';
import { hosting } from './actions/variants';

const board = 'multiplayer-game';
async function read(p: Player, key: string) {
  const value = await p.loc(board).getAttribute(key);
  if (!value) throw Error(p.id + ' missing ' + key);
  return value;
}

async function position(p: Player, game: string, live: string, shown = live) {
  await p.attribute(board, 'data-game-id', game);
  await p.attribute(board, 'data-fen', live);
  await p.attribute(board, 'data-shown-position', shown);
  if (p.id === 'C' || p.id === 'D') {
    await p.attribute(board, 'data-can-move', 'false');
    await p.absent('multiplayer-resign');
  }
}

async function opening(d: Director) {
  await hosting(d, 'AB');
  await d.step(
    ['join', 'Spaces', 'CD'],
    'Join one guest to each space',
    'Clara watches Alice and Devon watches Basil',
    () => d.together('CD', (p) => join(p, d.actor(p.id === 'C' ? 'A' : 'B')))
  );
  await queue(d, 'AB');
  const { white, black } = await formMatch(d, 'B');
  const game = await read(white, 'data-game-id');
  await d.step(
    ['watch', 'Matchmaking', 'CD'],
    'Compare the four boards before play',
    'Both guests follow the same match with no playing controls',
    async () => {
      const start = await read(white, 'data-fen');
      await d.together(d.all, async (p) => {
        await p.see(board);
        await position(p, game, start);
        await p.attribute(board, 'data-board-takes-moves', String(p === white));
      });
    }
  );
  await d.step(
    ['first', 'Opening', white.id],
    'White plays e4',
    'Both spaces receive the same opening position',
    async () => {
      await PLAY_E4(white.ui);
      const first = await read(white, 'data-fen');
      await d.together(d.all, async (p) => {
        await seeMatchMove(p, 1, 'e4');
        await position(p, game, first);
        await p.attribute(board, 'data-board-takes-moves', String(p === black));
      });
    }
  );
  return { white, black, game, first: await read(white, 'data-fen') };
}

async function reconnect(d: Director) {
  const { white, black, game, first } = await opening(d);
  const guest = d.actor('C');
  await d.step(
    ['offline', 'Connection', guest.id],
    'Disconnect Clara after the first move',
    'Clara keeps the opening position while the others remain connected',
    async () => {
      await guest.page.context().setOffline(true);
      await guest.see(H.statusConnectionMissing);
      await position(guest, game, first);
      await d.together('ABD', (p) => p.absent(H.statusConnectionMissing));
    }
  );
  await d.step(
    ['reply', 'Opening', black.id],
    'Black replies with e5',
    'Both players and Devon advance while Clara still sees only e4',
    async () => {
      await PLAY_E5(black.ui);
      const reply = await read(black, 'data-fen');
      if (first === reply)
        throw Error('Black’s reply did not change the position');
      await d.together('ABD', async (p) => {
        await seeMatchMove(p, 2, 'e5');
        await position(p, game, reply);
      });
      await guest.see(H.statusConnectionMissing);
      await seeMatchMove(guest, 1, 'e4');
      await noMatchMove(guest, 2);
      await position(guest, game, first);
    }
  );
  const live = await read(black, 'data-fen');
  await d.step(
    ['caught-up', 'Connection', guest.id],
    'Reconnect Clara',
    'All four boards show exactly two moves in the original game',
    async () => {
      await guest.page.context().setOffline(false);
      await guest.absent(H.statusConnectionMissing);
      await d.together(d.all, async (p) => {
        await seeMatchMove(p, 1, 'e4');
        await seeMatchMove(p, 2, 'e5');
        await noMatchMove(p, 3);
        await position(p, game, live);
        await p.attribute(board, 'data-board-takes-moves', String(p === white));
      });
    }
  );
  return { guest, black, game, live, first };
}

async function watch(d: Director) {
  const { guest, black, game, live, first } = await reconnect(d);
  await d.step(
    ['review', 'Move history', guest.id],
    'Clara reviews the first move',
    'Only Clara sees the earlier board. Everyone keeps the same live game.',
    async () => {
      await selectMatchMove(guest, 1);
      await guest.see('multiplayer-reviewing', 'e4');
      await position(guest, game, live, first);
      await d.together('ABD', async (p) => {
        await p.absent('multiplayer-reviewing');
        await position(p, game, live);
      });
    }
  );
  await d.step(
    ['result', 'Result', guest.id + black.id],
    'Return to live play and resign as Black',
    'All four boards agree that White won by resignation',
    async () => {
      await guest.hit('multiplayer-return-to-current');
      await guest.absent('multiplayer-reviewing');
      await position(guest, game, live);
      if (!(await black.loc('multiplayer-resign').isVisible()))
        await black.hit('multiplayer-open-commands');
      await black.hit(
        'multiplayer-resign',
        'multiplayer-confirm',
        'multiplayer-dismiss'
      );
      await d.together(d.all, async (p) => {
        await p.see('multiplayer-announcement');
        await position(p, game, live);
        await p.attribute(board, 'data-outcome', 'white');
        await p.attribute(board, 'data-reason', 'resignation');
        await p.attribute(board, 'data-can-move', 'false');
      });
    }
  );
}

export const watchers: Plan = {
  spec: journey({
    id: 'watchers',
    title: 'One match watched from two spaces',
    description:
      'Each player hosts a guest. Clara misses a reply, catches up and reviews a move privately before all four see the result.',
    features: ['games', 'chess', 'spaces', 'matchmaking'],
    roles: ['First host', 'Second host', 'Returning guest', 'Connected guest'],
    routes: spaceRoutes,
    states: [
      'watching',
      'offline',
      'missed reply',
      'caught up',
      'local review',
      'resignation',
    ],
    sources: [
      'play/matched-game-watchers',
      'play/matched-game-review',
      'play/matched-game-results',
    ],
  }),
  perform: watch,
};
