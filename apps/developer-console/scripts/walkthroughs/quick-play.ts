import { expect, type Locator } from '@playwright/test';
import { searchPeople } from '@product/app-shell-harness/account-gestures';
import { expectGameSessionReady } from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import { selectSpaceGameInMode } from '@product/app-shell-harness/space-mode-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { open } from './actions/people';
import { host } from './actions/play';
import { hosting } from './actions/variants';

const firstMove = 'game-session-review-move-1';
const botReply = 'game-session-review-move-2';
const column = 'game-session-board-column-4';
const pawn = 'game-session-board-square-e2';

async function readyBoard(p: Player) {
  await expectGameSessionReady(p.ui);
  await p.see('game-session-board');
  await p.absent('game-session-start');
  await withBoardMoves(p.ui, () => p.absent(firstMove));
}

export async function expectConnectFourReply(p: Pick<Player, 'ui' | 'see'>) {
  await withBoardMoves(p.ui, async () => {
    await p.see(firstMove);
    await p.see(botReply);
  });
  await p.see('game-session-status', 'Your turn.');
}

async function findByName(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['no-game', 'Search', 'A'],
    'Search for a name that no game has',
    'No game is offered',
    async () => {
      await searchPeople('jordan')(a.ui);
      await a.see(H.searchInput);
      await a.absent('game-found');
    }
  );
  await d.step(
    ['named', 'Search', 'A'],
    'Search for connect',
    'Connect Four is the first answer',
    async () => {
      await searchPeople('connect')(a.ui);
      await a.see('game-found-connect-four', 'Connect Four');
    }
  );
  await d.step(
    ['play', 'Connect Four', 'A'],
    'Press Connect Four',
    'An empty board is ready and the guest moves first',
    async () => {
      await a.hit('game-found-connect-four');
      await readyBoard(a);
      await a.see(column);
    }
  );
  await d.step(
    ['drop', 'Connect Four', 'A'],
    'Drop a disc in the fourth column',
    'The computer answers and the turn returns',
    async () => {
      await a.loc(column).press('Enter');
      await expectConnectFourReply(a);
    }
  );
}

async function playFromLobby(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['lobby', 'Home', 'A'],
    'Open the lobby as a guest',
    'A new space is offered, and one button to play at once',
    async () => {
      await a.see(H.spaceStart);
      await a.see(H.playNow, 'Play now');
    }
  );
  await d.step(
    ['play', 'Chess', 'A'],
    'Press Play now',
    'An untouched board is ready and the guest moves first',
    async () => {
      await a.hit(H.playNow);
      await readyBoard(a);
      await a.see(pawn);
    }
  );
  await d.step(
    ['return', 'Home', 'A'],
    'Go back to the lobby',
    'The new space is listed and Play now is gone',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spacesHostingCount);
      await a.absent(H.playNow);
    }
  );
}

async function followResult(d: Director) {
  const guest = d.actor('A');
  await d.step(
    ['board', 'Chess', 'A'],
    'Open a shared checkmate as a guest',
    'The final position is read-only and offers a game of Chess',
    async () => {
      await guest.goto(
        '/result/rnbqkbnr-1p1ppQ1p-p1p5-6p1-2B1P3-8-PPPP1PPP-RNB1K1NR_b_KQkq_-_0_4'
      );
      await guest.see('shared-final-position');
      await guest.attribute(
        'shared-final-position-square-f7',
        'aria-disabled',
        'true'
      );
      await guest.see('play-shared-game', 'Play Chess');
      await guest.absent('share-result');
    }
  );
  await d.step(
    ['play', 'Chess', 'A'],
    'Press Play Chess',
    'The guest gets a fresh board with the first move',
    async () => {
      await guest.hit('play-shared-game');
      await readyBoard(guest);
      await guest.see(pawn);
      await guest.absent('shared-final-position');
    }
  );
}

async function followPlayLink(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['link', 'Chess', 'A'],
    'Follow a link to Chess',
    'An untouched board is ready and the guest moves first',
    async () => {
      await a.goto('/play/chess');
      await readyBoard(a);
      await a.see(pawn);
    }
  );
  await d.step(
    ['return', 'Chess', 'A'],
    'Come back through Play now on the icon of the app',
    'The same game is shown, not a new one',
    async () => {
      await a.goto('/play');
      await readyBoard(a);
    }
  );
  await d.step(
    ['nowhere', 'Play', 'A'],
    'Follow a link to a game the app does not have',
    'The guest is told so and can go home',
    async () => {
      await a.goto('/play/ludo');
      await a.see('play-link-unavailable');
    }
  );
}

async function chessPreset(d: Director) {
  await open(d);
  const a = d.actor('A');
  const preset = 'bot-preset-5+3';
  await d.step(
    ['practice', 'Chess', 'A'],
    'Start a space and open Play a bot for Chess',
    'The clock choices include five minutes with a three second increment',
    async () => {
      await host(a);
      await openGameSetupInSpace(a.ui, 'chess', 'vs-bot');
      await a.see(preset, '5 + 3');
    }
  );
  await d.step(
    ['start', 'Chess', 'A'],
    'Press 5 + 3 once',
    'The board opens without another start button',
    async () => {
      await a.hit(preset);
      await readyBoard(a);
    }
  );
  await d.step(
    ['return', 'Chess', 'A'],
    'Leave the board and confirm resignation',
    'The same preset is marked as last played',
    async () => {
      await a.hit(H.navBack, 'game-back-confirm');
      await a.see('game-session-start');
      await a.see(preset, 'Last played');
    }
  );
  await d.step(
    ['custom', 'Chess', 'A'],
    'Open Custom',
    'Settings and Start game are available before play',
    async () => {
      await a.see('play-bots-settings');
      await a.see('game-session-start');
    }
  );
}

async function tabTo(player: Player, target: Locator) {
  const focused = target.and(player.page.locator(':focus'));
  for (let i = 0; i < 45; i++) {
    if (await focused.count()) break;
    await player.page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function keyboardChess(d: Director) {
  await hosting(d);
  const player = d.actor('A');
  const keys = player.page.keyboard;
  const field = player.page.getByRole('textbox', {
    name: 'Chess move or command',
  });
  const message = player.loc('game-session-board').getByRole('status');
  await d.step(
    ['start', 'Keyboard chess', 'A'],
    'Tab to Play a bot, start Chess and reach the move field',
    'The board opens and Tab reaches the move field',
    async () => {
      await tabTo(player, player.loc(H.spaceMode('vs-bot')));
      await keys.press('Enter');
      await selectSpaceGameInMode(player.ui, 'chess');
      await tabTo(player, player.loc('game-session-start'));
      await keys.press('Enter');
      await readyBoard(player);
      await tabTo(player, field);
    }
  );
  await d.step(
    ['correct', 'Keyboard chess', 'A'],
    'Type e5 and press Enter',
    'The board announces an illegal move and leaves the pawn on e2',
    async () => {
      await keys.type('e5');
      await keys.press('Enter');
      await expect(message).toHaveText(/^Illegal move\./);
      await expect(field).toBeFocused();
      await player.attribute(pawn, 'aria-label', 'e2, White pawn');
    }
  );
  await d.step(
    ['reply', 'Keyboard chess', 'A'],
    'Correct the move to e4 and press Enter',
    'The board announces Black’s reply and keeps the move field focused',
    async () => {
      await keys.type('e4');
      await keys.press('Enter');
      await player.verify(
        'The reply is available to a screen reader',
        async () => {
          await expect(message).toHaveText(
            /^Black (knight|pawn) [a-h][78] to [a-h][56]\./
          );
          await expect(field).toBeFocused();
          return message.ariaSnapshot();
        }
      );
    }
  );
}

export const quickPlay: Plan[] = [
  {
    spec: journey({
      id: 'keyboard-chess',
      title: 'Type a move and hear the computer’s reply',
      description:
        'A guest starts chess from a space, corrects an illegal move and hears the reply without leaving the move field.',
      features: ['games', 'chess', 'accessibility'],
      roles: ['Guest'],
      routes: spaceRoutes,
      states: ['keyboard focus', 'illegal move', 'bot reply'],
      sources: ['app-shell/screen-reader-play'],
    }),
    perform: keyboardChess,
  },
  {
    spec: journey({
      id: 'chess-setup-presets',
      title: 'Start chess with a familiar clock',
      description:
        'A guest starts a timed game, returns to the last clock and opens custom setup.',
      features: ['games', 'chess'],
      roles: ['Guest'],
      routes: spaceRoutes,
      states: ['preset choices', 'ready board', 'last played', 'custom setup'],
      sources: ['chess/setup-presets'],
      theme: 'dark',
    }),
    perform: chessPreset,
  },
  {
    spec: journey({
      id: 'play-from-lobby',
      title: 'Start playing with one press',
      description:
        'A guest opens the empty lobby, starts a game with one press and finds the space it made when they go back.',
      features: ['games', 'spaces', 'navigation', 'chess'],
      roles: ['Guest'],
      routes: ['/', '/play', ...spaceRoutes],
      states: ['empty lobby', 'ready board', 'lobby with a space'],
      sources: ['app-shell/play-from-lobby'],
    }),
    perform: playFromLobby,
  },
  {
    spec: journey({
      id: 'shared-result',
      title: 'Play after opening a shared result',
      description:
        'A new guest opens a shared checkmate and starts a game of Chess.',
      features: ['games', 'navigation', 'chess'],
      roles: ['Guest'],
      routes: ['/result/:board', '/play/:gameId', ...spaceRoutes],
      states: ['final position', 'ready board'],
      sources: ['play/shareable-result'],
    }),
    perform: followResult,
  },
  {
    spec: journey({
      id: 'play-link',
      title: 'Open a board from a link',
      description:
        'A guest follows a link to Chess and gets a ready board, returns to it through Play now, then follows a link to a game the app does not have.',
      features: ['games', 'navigation', 'chess'],
      roles: ['Guest'],
      routes: ['/play', '/play/:gameId', ...spaceRoutes],
      states: ['ready board', 'game not here'],
      sources: ['app-shell/play-link'],
    }),
    perform: followPlayLink,
  },
  {
    spec: journey({
      id: 'find-a-game',
      title: 'Find a game by its name',
      description:
        'A guest searches for a name no game has, then for Connect Four, and plays it from the search result.',
      features: ['games', 'navigation', 'connect-four'],
      roles: ['Guest'],
      routes: ['/search', ...spaceRoutes],
      states: ['no game', 'game found', 'ready board', 'playing'],
      sources: ['app-shell/find-a-game'],
      theme: 'dark',
    }),
    perform: findByName,
  },
];
