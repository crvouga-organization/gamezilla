import { expect } from '@playwright/test';
import { stopActiveSpace } from '@product/app-shell-harness/journey-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { chessControls } from './actions/chess-controls';
import { authenticate } from './actions/people';
import { host } from './actions/play';
import { hosting } from './actions/variants';

async function openStudyExplorer(a: Player) {
  await a.hit(H.gameMenu('chess'), H.gameChoice('study'));
  await a.see('chess-study-board');
  if (!(await a.loc('study-lines').isVisible()))
    await a.hit('game-command-more');
  await a.hit('study-lines');
  await a.page.getByRole('button', { name: 'Analyze from the start' }).click();
  const open = a.page.getByRole('button', { name: 'Opening explorer' });
  if (!(await open.isVisible())) await a.hit('game-command-more');
  await open.click();
}

async function openingExplorer(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const button = (name: string | RegExp) =>
    a.page.getByRole('button', { name });
  const sicilian = button(/^Play c5 .*53% for Black$/);
  await d.step(
    ['study', 'Chess Study', 'A'],
    'Open My lines and analyze from the start',
    'The opening explorer shows how often White played e4',
    async () => {
      await openStudyExplorer(a);
      await a.verify('White played e4 in 72,488 games', async () => {
        const e4 = button(/^Play e4 · 72,488 games/);
        await expect(e4).toBeVisible();
        return e4.innerText();
      });
    }
  );
  await d.step(
    ['replies', 'Opening explorer', 'A'],
    'Play e4 and compare Black’s replies',
    'Black played e5 most often and scored higher with c5',
    async () => {
      await button(/^Play e4 ·/).click();
      await a.verify('Compare popularity with Black’s score', async () => {
        const explanation = a.page.getByText(/e5 was played most.*53% with c5/);
        await expect(explanation).toBeVisible();
        await expect(sicilian).toBeVisible();
        return explanation.innerText();
      });
      await sicilian.click();
      await expect(a.page.getByText(/Sicilian Defense/).first()).toBeVisible();
    }
  );
  const context = a.page.context();
  try {
    await d.step(
      ['offline', 'Opening explorer', 'A'],
      'Disconnect and undo c5',
      'The replies to e4 still show the same score for Black',
      async () => {
        await context.setOffline(true);
        await button('Undo move').click();
        await a.verify('Black’s c5 score is available offline', async () => {
          await expect(sicilian).toBeVisible();
          return sicilian.innerText();
        });
      }
    );
  } finally {
    await context.setOffline(false);
  }
}

async function boardAppearance(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A');
  const b = d.actor('B');
  const menu = H.gameMenu('chess');
  const settings = H.gameChoice('settings');
  await d.step(
    ['choose', 'Chess settings', 'A'],
    'Choose Orchard and High contrast in chess settings',
    'Both choices appear together in the board preview',
    async () => {
      await host(a);
      await a.hit(menu, settings);
      await a.hit('chess-board-board-theme-control-emerald');
      await a.attribute('chess-look', 'data-look', 'emerald carved');
      await a.hit('chess-board-piece-set-control-high-contrast');
      await a.attribute('chess-look', 'data-look', 'emerald high-contrast');
    }
  );
  await d.step(
    ['close', 'Spaces', 'A'],
    'Stop the first space',
    'The first device returns to Spaces',
    async () => {
      await stopActiveSpace(a.ui);
      await a.see(H.spaceStopped);
    }
  );
  await d.step(
    ['restore', 'Chess settings', 'B'],
    'Open chess settings on the second device',
    'The same account shows High contrast pieces on Orchard squares',
    async () => {
      await host(b);
      await b.hit(menu, settings);
      await b.attribute('chess-look', 'data-look', 'emerald high-contrast');
    }
  );
  await d.step(
    ['reset', 'Chess settings', 'B'],
    'Reset chess settings',
    'The preview returns to Carved pieces on Maple squares',
    async () => {
      await b.hit('game-settings-reset');
      await b.attribute('chess-look', 'data-look', 'default carved');
      await b.reveal('chess-look');
    }
  );
}

async function stalemate(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const prompt = 'practice-prompt';
  const moveQueen = async (to: string) => {
    await a.loc('practice-board-square-d7').press('Enter');
    await a.loc('practice-board-square-' + to).press('Enter');
  };
  await d.step(
    ['syllabus', 'Chess', 'A'],
    'Choose How to play',
    'The syllabus runs from the first pawn move to saving a draw',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('how-to-play'));
      await a.see('practice-lesson-1', 'Advance a pawn');
      await a.see('practice-lesson-19');
    }
  );
  await d.step(
    ['challenge', 'Lesson', 'A'],
    'Open Avoid stalemate',
    'White must finish with checkmate, not a draw',
    async () => {
      await a.hit('practice-lesson-13');
      await a.see(prompt, 'not a draw');
      await a.see('practice-board-square-d7');
    }
  );
  await d.step(
    ['stalemate', 'Lesson', 'A'],
    'Move the queen to c7',
    'The move is named as a stalemate and the queen returns to d7',
    async () => {
      await moveQueen('c7');
      await a.see(prompt, 'That is stalemate');
      await a.absent('practice-next');
    }
  );
  await d.step(
    ['checkmate', 'Lesson', 'A'],
    'Move the queen to d8 instead',
    'Checkmate completes the lesson',
    async () => {
      await moveQueen('d8');
      await a.see(prompt, 'Lesson complete');
      await a.see('practice-next');
    }
  );
}

async function firstLesson(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const practice = (square: string) =>
    a.loc('practice-board-square-' + square).press('Enter');
  await d.step(
    ['pawn', 'First move', 'A'],
    'Open the first chess lesson',
    'White can move the pawn on e2',
    async () => {
      await a.hit(
        H.gameMenu('chess'),
        H.gameChoice('how-to-play'),
        'practice-continue'
      );
      await a.see('practice-board-square-e2');
      await a.see('practice-prompt', 'two squares ahead');
    }
  );
  await d.step(
    ['short', 'First move', 'A'],
    'Try one square',
    'The companion explains the shorter move and offers a retry',
    async () => {
      await practice('e2');
      await practice('e3');
      await a.see('practice-prompt', 'One step works too');
      await a.absent('practice-next');
    }
  );
  await d.step(
    ['complete', 'First move', 'A'],
    'Move two squares',
    'Play is available alongside the next lesson',
    async () => {
      await practice('e2');
      await practice('e4');
      await a.see('practice-play', 'Easy');
      await a.see('practice-next');
    }
  );
}

async function firstGame(d: Director) {
  await firstLesson(d);
  const a = d.actor('A');
  await d.step(
    ['game', 'Play', 'A'],
    'Play the computer',
    'A fresh game opens with help close by',
    async () => {
      await a.hit('practice-play');
      await a.see('game-session-board-square-e2');
      await a.see('play-bots-learn');
    }
  );
  await d.step(
    ['learn', 'Play', 'A'],
    'Ask for a lesson',
    'The next unfinished lesson opens with a way back',
    async () => {
      await a.hit('play-bots-learn');
      await a.see('practice-prompt', 'to d5');
      await a.see('practice-play', 'Back to game');
    }
  );
  await d.step(
    ['return', 'Play', 'A'],
    'Return and make the first move',
    'The pawn lands on e4 on the game board',
    async () => {
      await a.hit('practice-play');
      await a.loc('game-session-board-square-e2').press('Enter');
      await a.loc('game-session-board-square-e4').press('Enter');
      await a.attribute(
        'game-session-board-square-e4',
        'aria-label',
        'e4, White pawn'
      );
    }
  );
}

async function importedHistory(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const game = {
    id: 'Game0001',
    createdAt: 1798600000000,
    variant: 'standard',
    pgn: `[Site "https://lichess.org/game/Game0001"]
[White "River"]
[Black "Pine"]
[Result "1-0"]

1. e4 e5 2. Nf3 1-0`,
  };
  await a.page.route('**/api/lichess-export**', async (route) => {
    const user = new URL(route.request().url()).searchParams.get('user');
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': d.stack.web },
      contentType: 'application/x-ndjson',
      body: user === 'River' ? JSON.stringify(game) + '\n' : '',
    });
  });
  const button = (name: string) =>
    a.page.getByRole('button', { name, exact: true });
  await d.step(
    ['import', 'Chess History', 'A'],
    'Import the public games of River twice',
    'History keeps one copy and reports the duplicate',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('history'));
      await button('Lichess games').click();
      await a.page
        .getByRole('textbox', { name: /Lichess username/ })
        .fill('River');
      await button('Import games').click();
      await a.page.getByText('1 added · 0 already here').waitFor();
      await button('Import games').click();
      await a.verify('One game already here', () =>
        a.page.getByText('0 added · 1 already here').innerText()
      );
    }
  );
  await d.step(
    ['replay', 'Chess History', 'A'],
    'Open River vs Pine, return to the start and advance one move',
    'The imported game opens in Study with the white pawn on e4',
    async () => {
      await a.page.getByText('River vs Pine', { exact: true }).click();
      await button('First position').click();
      await button('Next move').click();
      await a.attribute(
        'chess-study-board-square-e4',
        'aria-label',
        'e4, White pawn'
      );
    }
  );
}

export const chessLessons: Plan[] = [
  ...(['desktop', 'mobile'] as const).map((device) => ({
    spec: journey({
      id: 'first-chess-game-' + device,
      device,
      title: 'From one pawn move to a game of chess',
      description:
        'Get feedback on a short push, finish the lesson and try a game with a lesson beside it.',
      roles: ['Learner'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['retry', 'completed', 'playing'],
      sources: ['chess/learning-chess'],
    }),
    perform: firstGame,
  })),
  {
    spec: journey({
      id: 'chess-controls',
      title: 'Keep chess controls across devices',
      description:
        'Change premoves and board highlights independently, then mute and restore sound across two devices.',
      roles: ['Player', 'Second device'],
      features: ['games', 'chess', 'settings'],
      routes: [...spaceRoutes, '/more'],
      states: ['choose', 'follow', 'reverse', 'mute', 'restore'],
      sources: ['chess/chess-controls'],
    }),
    perform: chessControls,
  },
  {
    spec: journey({
      id: 'opening-explorer',
      title: 'Compare opening moves in Chess Study',
      description:
        'Follow e4 into the Sicilian Defense, then return to the replies without a connection.',
      roles: ['Player'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['study', 'replies', 'offline'],
      sources: ['chess/opening-explorer'],
    }),
    perform: openingExplorer,
  },
  {
    spec: journey({
      id: 'chess-appearance',
      title: 'Keep a chessboard across devices',
      description:
        'Preview a board and pieces, see them on another device and restore the defaults.',
      roles: ['Player', 'Second device'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['choose', 'restore', 'reset'],
      sources: ['chess/chess-appearance'],
    }),
    perform: boardAppearance,
  },
  {
    spec: journey({
      id: 'chess-practice',
      title: 'Choose a chess practice opponent',
      description:
        'Try the highest level with Kit and see how the attacking opponent responds to e4.',
      roles: ['Player'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['setup', 'playing'],
      sources: ['chess/computer-practice'],
    }),
    async perform(d) {
      await hosting(d);
      const a = d.actor('A');
      await d.step(
        ['setup', 'Chess Study', 'A'],
        'Open Study and choose Play the computer',
        'The picker shows the first and last levels with Steady selected',
        async () => {
          await a.hit(H.gameMenu('chess'), H.gameChoice('study'));
          await a.see('chess-study-board');
          if (!(await a.loc('study-computer').isVisible()))
            await a.hit('game-command-more');
          await a.hit('study-computer');
          await a.see('level-first', 'First steps');
          await a.see('level-summit', 'Summit');
          await a.attribute('level-steady', 'aria-checked', 'true');
        }
      );
      await d.step(
        ['playing', 'Chess Study', 'A'],
        'Select Summit and Kit, play White and move the pawn to e4',
        'The board names Kit and Summit with a rating estimate. Kit replies with c5.',
        async () => {
          await a.hit('level-summit', 'opponent-kit', 'study-play-white');
          await a.see('study-opponent', 'Kit · Summit · ~');
          await a.loc('chess-study-board-square-e2').press('Enter');
          await a.loc('chess-study-board-square-e4').press('Enter');
          await a.attribute(
            'chess-study-board-square-c5',
            'aria-label',
            'c5, Black pawn'
          );
        }
      );
    },
  },
  {
    spec: journey({
      id: 'learn-stalemate',
      title: 'Tell checkmate from stalemate in a chess lesson',
      description:
        'Throw a won practice position away with a stalemate, read why, then finish it with checkmate.',
      roles: ['Learner'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['syllabus', 'retry', 'completed'],
      sources: ['chess/learning-chess'],
    }),
    perform: stalemate,
  },
  {
    spec: journey({
      id: 'lichess-history',
      title: 'Bring public Lichess games to Chess History',
      description:
        'Import a sample public game twice, keep a single device copy and replay the first move.',
      roles: ['Player'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['import', 'replay'],
      sources: ['chess/lichess-history'],
    }),
    perform: importedHistory,
  },
];
