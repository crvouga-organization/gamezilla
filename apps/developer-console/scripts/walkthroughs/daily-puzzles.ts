import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { open } from './actions/people';

async function today(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['today', 'Daily Puzzles', 'A'],
    'Open Games, choose Puzzles and select Daily Puzzles',
    'Each game shows the number of its puzzle and a new player has no days in a row',
    async () => {
      await a.hit(H.spacesGamesTab, 'browse-mode-puzzle');
      await a.see('daily-puzzles-entry', 'Daily Puzzles');
      await a.hit('daily-puzzles-entry');
      await a.attribute('daily-puzzles-today', 'aria-selected', 'true');
      await a.see('daily-puzzles-streak', '0');
      await a.see('daily-puzzle-today-chess', 'Not played yet');
      await a.see('daily-puzzle-today-numberlink', 'Not played yet');
      await a.absent('daily-puzzle-archive-numberlink');
    }
  );
  await d.step(
    ['earlier', 'Daily Puzzle Archive', 'A'],
    'Open Archive and choose Numberlink',
    'The newest day is first and every day can still be played',
    async () => {
      await a.hit('daily-puzzles-archive');
      await a.attribute('daily-puzzles-archive', 'aria-selected', 'true');
      await a.absent('daily-puzzle-today-numberlink');
      await a.hit('daily-puzzle-archive-numberlink');
      await a.see('daily-puzzle-archive-screen', 'Not played yet');
    }
  );
  await d.step(
    ['play', 'Numberlink', 'A'],
    'Return to Today and open the Numberlink puzzle',
    'The puzzle opens on the board without choosing a pack',
    async () => {
      await a.hit(
        H.navBack,
        'daily-puzzles-today',
        'daily-puzzle-today-numberlink'
      );
      await a.see('numberlink-board');
    }
  );
}

export const dailyPuzzles: Plan[] = [
  {
    spec: journey({
      id: 'daily-puzzle',
      title: 'Find and open the puzzle of the day',
      description:
        'See today’s puzzle in every game, look back at earlier days and start the Numberlink one.',
      roles: ['Solver'],
      features: ['games', 'puzzles', 'numberlink'],
      routes: [
        ...spaceRoutes,
        '/daily',
        '/daily/:gameId',
        '/daily/:gameId/:number',
      ],
      states: ['today', 'earlier days', 'playing'],
      sources: ['puzzles/daily-puzzle'],
    }),
    perform: today,
  },
];
