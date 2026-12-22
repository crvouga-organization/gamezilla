import { searchPeople } from '@libs/runtime-harness-ts/account-gestures';
import {
  expectGameSessionBotReply,
  expectGameSessionReady,
  playGameSessionE4,
} from '@libs/runtime-harness-ts/game-session-journey';
import { spaceLinkFromLocation } from '@libs/runtime-harness-ts/journey-types';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { journey, spaceRoutes } from '@pkgs/experience-harness-ts/catalog';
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
async function firstChessMove(d: Director, a: Player) {
  await d.step(
    ['press', 'Home', 'A'],
    'Press Chess on the home screen',
    'A board against the computer is ready for the first move',
    async () => {
      await a.hit(H.quickPlay('chess'));
      await readyBoard(a);
    }
  );
  await d.step(
    ['move', 'Chess', 'A'],
    'Move the king pawn two squares',
    'The computer answers and returns the turn',
    async () => {
      await playGameSessionE4(a.ui);
      await expectGameSessionBotReply(a.ui);
      await a.see(firstMove, 'e4');
      await a.see(botReply);
    }
  );
}
async function playFromHome(d: Director) {
  await open(d);
  const a = d.actor('A');
  await firstChessMove(d, a);
  const reply = await a.loc(botReply).innerText();
  const space = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!space) throw Error('No space ID in the current link');
  await d.step(
    ['home', 'Home', 'A'],
    'Minimize the board',
    'Home shows the space that was started and every game above it',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spaceLobbyCard(space));
      await a.see(H.quickPlay('connect-four'));
    }
  );
  await d.step(
    ['under-way', 'Home', 'A'],
    'Press Connect Four while the chess game is under way',
    'The chess game returns with both moves and a sentence says why',
    async () => {
      await a.hit(H.quickPlay('connect-four'));
      await a.see('space-still-playing', 'Chess');
      await a.see(firstMove, 'e4');
      await a.see(botReply, reply);
      await a.absent('game-session-review-move-3');
    }
  );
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

export const quickPlay: Plan[] = [
  {
    spec: journey({
      id: 'play-from-home',
      title: 'One press from home to a board',
      description:
        'A guest presses Chess on the home screen, plays the first move and returns home. Pressing another game brings back the one under way.',
      features: ['games', 'spaces', 'chess'],
      roles: ['Guest'],
      routes: spaceRoutes,
      states: ['home', 'ready board', 'playing', 'still under way'],
      sources: ['runtime/play-from-lobby'],
    }),
    perform: playFromHome,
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
      sources: ['runtime/find-a-game'],
      theme: 'dark',
    }),
    perform: findByName,
  },
];
