import { searchPeople } from '@product/app-shell-harness/account-gestures';
import { expectGameSessionReady } from '@product/app-shell-harness/game-session-journey';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { open } from './actions/people';

const firstMove = 'game-session-review-move-1';
const botReply = 'game-session-review-move-2';
const column = 'game-session-board-column-4';

async function readyBoard(p: Player) {
  await expectGameSessionReady(p.ui);
  await p.see('game-session-board');
  await p.absent('game-session-start');
  await p.absent(firstMove);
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
      await a.see(firstMove);
      await a.see(botReply);
    }
  );
}

async function seeLobby(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['lobby', 'Home', 'A'],
    'Open the lobby as a guest',
    'A new space is offered and no game is',
    async () => {
      await a.see(H.spaceStart);
      await a.absent('quick-play-chess');
    }
  );
}

export const quickPlay: Plan[] = [
  {
    spec: journey({
      id: 'lobby-offers-spaces',
      title: 'The lobby is about spaces',
      description:
        'A guest opens the lobby and is offered a new space, with no game to start from there.',
      features: ['spaces', 'navigation'],
      roles: ['Guest'],
      routes: ['/'],
      states: ['empty lobby'],
      sources: ['app-shell/play-from-lobby'],
    }),
    perform: seeLobby,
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
