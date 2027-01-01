import { expect } from '@playwright/test';
import { observeBotGameJourney } from '@product/app-shell-harness/bot-game-journey';
import { expectStartable } from '@product/app-shell-harness/game-session-journey';
import { readPublicGameSession } from '@product/app-shell-harness/game-session-party-turn';
import {
  openGameSetupInSpace,
  openTab,
} from '@product/app-shell-harness/journey-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import {
  journey,
  localGames,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { authenticate } from './people';
import { host, presence } from './play';
import { hosting } from './variants';

async function botTable(a: Player, name: string) {
  await a.verify(
    name + ' has an active board and all expected bots',
    async () => {
      await observeBotGameJourney(
        { act: async (_name, act) => act(a.ui) },
        name
      );
      return 'Board displayed with the selected seats';
    }
  );
}
async function advance(d: Director, a: Player) {
  await d.step(
    ['opening', 'Classic Quoridor', 'A'],
    'Play against the computer and advance to e2',
    'The computer replies and returns the turn',
    async () => {
      await a.hit(
        H.gameMenu('quoridor'),
        H.gameChoice('vs-bot'),
        'game-session-start'
      );
      await botTable(a, 'Classic Quoridor');
      await a.hit('game-session-board-action-e2');
      await a.see('game-session-review-move-1', 'e2');
      await a.see('game-session-review-move-2');
      await a.absent('game-session-versus');
    }
  );
  const state = await readPublicGameSession(a.ui);
  expect(state.ply).toBe(2);
  const link = spaceLinkFromLocation(a.page.url());
  return async () =>
    a.verify('Same space, position and turn', async () => {
      const next = await readPublicGameSession(a.ui);
      expect(spaceLinkFromLocation(a.page.url())).toBe(link);
      expect(next.status).toBe('active');
      expect(next.position).toBe(state.position);
      expect(next.turn).toBe(state.turn);
      expect(next.ply).toBe(2);
      return 'Two moves played, ' + next.turn + ' to move';
    });
}
async function returning(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const same = await advance(d, a);
  const link = spaceLinkFromLocation(a.page.url());
  const id = link.split('/')[2];
  if (!id) throw Error('No space ID in the current link');
  const card = H.spaceLobbyCard(id);
  await d.step(
    ['minimize', 'Lobby', 'A'],
    'Minimize the active board',
    'The host can return through the retained space card',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(card);
    }
  );
  await d.step(
    ['return', 'Lobby', 'A'],
    'Reopen the retained space',
    'The board resumes at the bot reply',
    async () => {
      await a.hit(card);
      await a.see('game-session-review-move-2');
      await same();
    }
  );
  await d.step(
    ['back', 'Resignation', 'A'],
    'Navigate back during play',
    'The choice to stay is available before resignation',
    async () => {
      await a.hit(H.navBack);
      await a.see('game-back-confirm', 'Resign game');
      await a.see('game-back-stay');
    }
  );
  await d.step(
    ['stay', 'Resignation', 'A'],
    'Keep playing',
    'The original position is intact',
    async () => {
      await a.hit('game-back-stay');
      await a.absent('game-back-confirm');
      await same();
    }
  );
  await resignAndReturn(d, link);
}
async function resignAndReturn(d: Director, link: string) {
  const a = d.actor('A');
  await d.step(
    ['resign', 'Resignation', 'A'],
    'Go back and confirm resignation',
    'The bot setup is ready for another game in the same space',
    async () => {
      await a.hit(H.navBack, 'game-back-confirm');
      await a.see('game-session-start');
      await expectStartable(a.ui);
      await a.absent('game-back-confirm');
      expect(spaceLinkFromLocation(a.page.url())).toBe(link);
    }
  );
  await d.step(
    ['choices', 'Game choices', 'A'],
    'Go back from the Quoridor setup',
    'The game choices reopen inside the original space',
    async () => {
      await a.hit(H.navBack);
      await a.see(H.gameChoices);
      await a.absent('game-session-start');
      expect(spaceLinkFromLocation(a.page.url())).toBe(link);
    }
  );
}
function seats(family: 'word-tiles' | 'light-cycles', count: 3 | 4): Plan {
  const tiles = family === 'word-tiles';
  const name = tiles
    ? 'Word Tiles for ' + (count === 3 ? 'three' : 'four')
    : 'Light Cycles ' + (count === 3 ? 'Trio' : 'Quad');
  const mode = family + '-' + count;
  return {
    spec: journey({
      id: mode,
      title: name,
      description:
        'Choose a ' +
        count +
        '-seat table, check the selected mode and fill the other seats with bots.',
      roles: ['Host'],
      routes: spaceRoutes,
      features: ['games', family],
      states: [
        'mode selection',
        count + ' seats',
        'bots',
        tiles ? 'rack' : 'arena',
      ],
      sources: [
        'journeys/' + family + '-start',
        'play/multi-seat-games',
        ...(tiles ? [] : ['light-cycles/light-cycles-bots-and-modes']),
      ],
    }),
    async perform(d) {
      await hosting(d);
      const a = d.actor('A');
      await d.step(
        ['mode', name, 'A'],
        'Choose the ' + count + '-seat mode',
        'Setup reflects the selected variant',
        async () => {
          await openGameSetupInSpace(a.ui, mode, 'vs-bot', family);
          await expect(a.loc(H.gameMode(mode))).toHaveAttribute(
            'aria-checked',
            'true'
          );
          await a.see('game-session-start');
        }
      );
      await d.step(
        ['play', name, 'A'],
        'Start with ' + (count - 1) + ' bots',
        'There is exactly one seat per player and the board is active',
        async () => {
          await a.hit('game-session-start');
          await botTable(a, name);
          await a.see('game-session-board-' + (tiles ? 'rack' : 'arena'));
        }
      );
    },
  };
}
export const local: Plan[] = [
  {
    spec: journey({
      id: 'quoridor-return',
      title: 'Stay, return or resign',
      description:
        'Reopen the same Quoridor position from the lobby. Cancel a resignation, then confirm it and go back from bot setup to game choices.',
      features: ['games', 'quoridor', 'spaces'],
      roles: ['Host'],
      routes: spaceRoutes,
      states: [
        'bot reply',
        'minimized',
        'resumed',
        'confirmation',
        'stay',
        'resigned',
        'game choices',
      ],
      sources: [
        'journeys/return-to-quoridor',
        'journeys/back-from-quoridor',
        'quoridor/quoridor-movement',
      ],
    }),
    perform: returning,
  },
  seats('word-tiles', 3),
  seats('word-tiles', 4),
  seats('light-cycles', 3),
  seats('light-cycles', 4),
];

const court = 'game-session-board-';
async function courtControls(a: Player, sides: string[]) {
  await a.see(court + 'status');
  await a.verify(
    'Available paddles: ' + (sides.join(', ') || 'none'),
    async () => {
      for (const [side, id] of [
        ['white', 'first'],
        ['black', 'second'],
      ] as const)
        await expect(a.loc(court + id + '-paddle')).toHaveAttribute(
          'data-controlled',
          String(sides.includes(side))
        );
      return sides.length + ' paddle controls';
    }
  );
}
async function steer(a: Player, key: string) {
  const paddle = a.loc(court + 'first-paddle');
  const before = await paddle.getAttribute('y');
  if (!before) throw Error('Missing paddle');
  await a.loc('game-session-board').press(key);
  await a.page.keyboard.down(key);
  try {
    await expect(paddle).not.toHaveAttribute('y', before, { timeout: 8500 });
  } finally {
    await a.page.keyboard.up(key);
  }
}
async function setupCourt(d: Director, bot: boolean) {
  const a = d.actor('A');
  await hosting(d, 'A');
  await d.step(
    ['setup', 'Pong', 'A'],
    bot ? 'Set up a paddle against a bot' : 'Put both paddles on one keyboard',
    'The host can start a game without inviting another device',
    async () => {
      await openGameSetupInSpace(a.ui, 'pong', bot ? 'vs-bot' : 'vs-human');
      if (bot) {
        await a.see('game-session-start');
        return;
      }
      await a.hit(
        'game-session-create',
        'game-session-black-choices',
        'game-session-black-local',
        'game-session-ready'
      );
      await expectStartable(a.ui);
    }
  );
  return a;
}
async function pongOffline(d: Director) {
  const a = await setupCourt(d, true);
  await d.step(
    ['connection', 'Offline', 'A'],
    'Disconnect before starting',
    'The start action remains available offline',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await expect(a.loc('game-session-start')).toBeEnabled();
    }
  );
  await d.step(
    ['serve', 'Offline', 'A'],
    'Start and steer the left paddle',
    'The ball moves while disconnected and only the human paddle is enabled',
    async () => {
      await a.hit('game-session-start');
      await courtControls(a, ['white']);
      await steer(a, 'ArrowUp');
      const ball = a.loc(court + 'ball');
      await expect(ball).toBeVisible();
      const x = await ball.getAttribute('data-ball-x');
      if (!x) throw Error('Ball position unavailable');
      await expect(ball).not.toHaveAttribute('data-ball-x', x);
    }
  );
  await d.step(
    ['online', 'Pong', 'A'],
    'Restore the connection during local play',
    'Paddle ownership and the local match persist',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await courtControls(a, ['white']);
    }
  );
}
async function watchPong(d: Director) {
  const a = await setupCourt(d, false),
    b = d.actor('B');
  await d.step(
    ['serve', 'Pong', 'A'],
    'Share the device and start the game',
    'Both paddle controls belong to the host device',
    async () => {
      await a.hit('game-session-start');
      await courtControls(a, ['white', 'black']);
      await steer(a, 'w');
    }
  );
  await d.step(
    ['spectate', 'Watch', 'B'],
    'Join the space during play',
    'The observer sees the court without paddle controls',
    async () => {
      await b.goto(spaceLinkFromLocation(await a.takeAddress()));
      await joinFromLink(b.ui);
      await courtControls(b, []);
      await b.see(court + 'ball');
      await courtControls(a, ['white', 'black']);
    }
  );
  await d.step(
    ['follow', 'Watch', 'A'],
    'Move the left paddle down',
    'Both courts show the new position',
    async () => {
      const paddle = court + 'first-paddle';
      const before = await a.loc(paddle).getAttribute('y');
      if (!before) throw Error('Missing paddle position');
      await steer(a, 's');
      await expect
        .poll(async () => {
          const host = Number(await a.loc(paddle).getAttribute('y'));
          const guest = Number(await b.loc(paddle).getAttribute('y'));
          return host > Number(before) && Math.abs(host - guest) < 1;
        })
        .toBe(true);
      await courtControls(b, []);
    }
  );
}
local.push(
  {
    spec: journey({
      id: 'pong-offline',
      title: 'A serve without a connection',
      description:
        'Start local Pong against a bot after losing the connection. Restore connectivity during play.',
      roles: ['Host'],
      features: ['games', 'pong', 'presence'],
      routes: spaceRoutes,
      states: ['ready', 'offline', 'paddle control', 'reconnected'],
      sources: ['pong/pong-local-play', 'play/game-session-offline'],
    }),
    perform: pongOffline,
  },
  {
    spec: journey({
      id: 'pong-watch',
      title: 'Two paddles, one keyboard',
      description:
        'Join a local two-player game from a second device and watch paddle movement from the audience.',
      roles: ['Local players', 'Observer'],
      features: ['games', 'pong', 'spaces'],
      routes: spaceRoutes,
      states: [
        'local seats',
        'paddle controls',
        'spectating',
        'shared position',
      ],
      sources: ['pong/pong-local-watch', 'pong/pong-local-play'],
    }),
    perform: watchPong,
  }
);

async function compareLobbies(d: Director) {
  await d.step(
    ['lobby', 'Devices', 'AB'],
    'Compare two empty lobbies',
    'Both devices are signed in without a hosted space',
    () =>
      d.together('AB', async (p) => {
        await openTab(p.ui, H.tabSpaces);
        await p.see(H.spaceStart);
        await expect(
          p.page.locator('[data-testid^=space-lobby-card-]:visible')
        ).toHaveCount(0);
      })
  );
}
async function offlineSpace(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A'),
    b = d.actor('B');
  await compareLobbies(d);
  await d.step(
    ['lost', 'Connection', 'A'],
    'Disconnect only the first device',
    'The second device stays online',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await b.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['host', 'Devices', 'A'],
    'Start a space offline',
    'Only the disconnected device has the new space',
    async () => {
      await host(a);
      await b.see(H.spaceStart);
      await expect(
        b.page.locator('[data-testid^=space-lobby-card-]:visible')
      ).toHaveCount(0);
    }
  );
  const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!id) throw Error('The offline space has no address');
  const card = H.spaceLobbyCard(id);
  await d.step(
    ['online', 'Connection', 'A'],
    'Restore the hosting connection',
    'The same space appears in the other lobby',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await b.see(card);
    }
  );
  await d.step(
    ['people', 'Presence', 'B'],
    'Open People on the second device',
    'The mirror sees a single account and may request control',
    async () => {
      await b.hit(card);
      await b.see('space-use-this-device');
      await presence(b, 1);
    }
  );
}
local.push({ spec: localGames.offlineSpace, perform: offlineSpace });

async function connectBot(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['bot', 'Connect Four', 'A'],
    'Choose a computer opponent',
    'The board opens for the first human move',
    async () => {
      await a.hit(
        H.gameMenu('connect-four'),
        H.gameChoice('vs-bot'),
        'game-session-start'
      );
      await a.see('game-session-board');
      await a.see('game-session-board-column-4');
      await a.absent('game-session-versus');
    }
  );
  for (const [move, col] of [
    [2, 4],
    [4, 3],
    [6, 2],
  ] as const) {
    await d.step(
      ['ply-' + move, 'Connect Four', 'A'],
      'Place a disc in column ' + col,
      'The bot responds and the human turn returns',
      async () => {
        const column = a.loc('game-session-board-column-' + col);
        await expect(column).toBeEnabled();
        await column.press('Enter');
        await a.see('game-session-review-move-' + move);
        const state = await readPublicGameSession(a.ui);
        expect(state.ply).toBe(move);
        expect(state.status).toBe('active');
        expect(state.turn).toBe('white');
      }
    );
  }
}
local.push({ spec: localGames.connectBot, perform: connectBot });
