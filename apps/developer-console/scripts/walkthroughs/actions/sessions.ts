import { expect } from '@playwright/test';
import {
  expectGameSessionBotReply,
  expectGameSessionReady,
  expectGameSessionResigned,
  playGameSessionE4,
  prepareGameSession,
  resignGameSession,
  startGameSession,
  startGameSessionAgainstBot,
  startReadyGame,
} from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { stopActiveSpace } from '@product/app-shell-harness/journey-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { solveChessPuzzleByHint } from '@product/app-shell-harness/puzzle-gestures';
import {
  expectPuzzlePlayable,
  joinFromLink,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { accounts } from './people';
import { join, table } from './play';
import { hosting } from './variants';

async function againstBot(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['start', 'Chess', 'A'],
    'Start chess against a bot',
    'The human plays White and moves first',
    async () => {
      await startGameSessionAgainstBot(a.ui);
      const start = a.loc('game-session-start');
      await start.or(a.loc('game-session-board')).first().waitFor();
      if (await start.isVisible()) await a.hit('game-session-start');
      await expectGameSessionReady(a.ui);
      await a.see('game-session-board');
    }
  );
  await d.step(
    ['reply', 'Chess', 'A'],
    'Move the king pawn two squares',
    'The bot gives a legal reply and returns the turn',
    async () => {
      await playGameSessionE4(a.ui);
      await expectGameSessionBotReply(a.ui);
      await a.see('game-session-review-move-1', 'e4');
      await a.see('game-session-review-move-2');
    }
  );
  return a;
}
export async function reviewBot(d: Director, begin = againstBot) {
  const a = await begin(d);
  await d.step(
    ['resign', 'Result', 'A'],
    'Resign to the bot',
    'Black wins by resignation and a new game is available',
    async () => {
      await resignGameSession(a.ui);
      await expectGameSessionResigned(a.ui);
      await a.see('play-bots-outcome', 'You lost');
    }
  );
  await d.step(
    ['review', 'Review', 'A'],
    'Review the opening move',
    'The player can inspect a previous position after the game',
    async () => {
      await a.hit('game-session-review-start', 'game-session-review-move-1');
      await a.see('game-session-back-to-live');
      await a.see('game-session-review-move-1', 'e4');
    }
  );
  await d.step(
    ['return', 'Review', 'A'],
    'Return to the final position',
    'The original result and both moves remain',
    async () => {
      await a.hit('game-session-back-to-live');
      await a.absent('game-session-back-to-live');
      await a.see('game-session-status', 'Black wins by resignation');
      await withBoardMoves(a.ui, () => a.see('game-session-review-move-2'));
    }
  );
}
async function reopen(d: Director) {
  const a = await againstBot(d);
  const reply = await a.loc('game-session-review-move-2').innerText();
  await d.step(
    ['refresh', 'Recovery', 'A'],
    'Refresh the open game',
    'The same moves and turn are restored',
    async () => {
      const path = a.page.url();
      await a.page.reload();
      await a.see('game-session-board');
      expect(a.page.url()).toBe(path);
      await a.see('game-session-review-move-1', 'e4');
      await a.see('game-session-review-move-2', reply);
      await a.see('game-session-status', 'Your turn');
    }
  );
}
export async function seats(
  d: Director,
  play: (d: Director, a: Player, b: Player) => Promise<void>
) {
  await hosting(d, 'A', accounts);
  await d.step(
    ['join', 'Space', d.all.slice(1)],
    'Join the host’s space',
    'Guests can join and only Alice has host controls',
    () => d.together(d.all.slice(1), (p) => join(p, d.actor('A')))
  );
  await table(d, play, d.all.includes('C') ? d.actor('C') : undefined);
}
async function offerDraw(a: Player) {
  const fast = a.loc('game-session-offer-draw');
  if (await fast.isVisible()) await fast.click();
  else {
    if (!(await a.loc('game-session-offer').isVisible()))
      await a.hit('game-session-commands');
    await a.hit('game-session-offer');
  }
}
async function agreed(d: Director, a: Player, b: Player) {
  const watcher = d.actor('C');
  await d.step(
    ['start', 'Table game', 'A'],
    'Start with a third person watching',
    'All three devices show the board. The watcher has no seat.',
    async () => {
      await startReadyGame(a.ui);
      await d.together(d.all, (p) => p.see('game-session-board'));
      await watcher.absent('game-session-resign');
    }
  );
  await d.step(
    ['offer', 'Draw', 'A'],
    'Offer a draw',
    'Only the opponent can accept or reject the offer',
    async () => {
      await offerDraw(a);
      await b.see('game-session-agree');
      await b.see('game-session-reject');
      await a.see('game-session-draw-offer');
      await watcher.absent('game-session-agree');
      await a.absent('game-session-agree');
    }
  );
  await d.step(
    ['agree', 'Draw', 'B'],
    'Agree to the draw',
    'Both players and the watcher see the same final result',
    async () => {
      await b.hit('game-session-agree');
      await d.together(d.all, (p) =>
        p.see('game-session-status', 'drawn by agreement')
      );
    }
  );
}
async function refused(d: Director, a: Player, b: Player) {
  await d.step(
    ['start', 'Table game', 'A'],
    'Start a game and offer a draw',
    'Black can decline the offer',
    async () => {
      await startReadyGame(a.ui);
      await offerDraw(a);
      await b.see('game-session-reject');
    }
  );
  await d.step(
    ['reject', 'Draw', 'B'],
    'Decline the draw',
    'The offer clears on both boards and White keeps the turn',
    async () => {
      await b.hit('game-session-reject');
      await b.absent('game-session-agree');
      await a.absent('game-session-draw-offer');
      await a.see('game-session-status', 'Your turn');
    }
  );
  await d.step(
    ['continue', 'Table game', 'A'],
    'Continue with e4',
    'Both players see the move following a declined offer',
    async () => {
      await playGameSessionE4(a.ui);
      await d.together(d.all, (p) => p.see('game-session-review-move-1', 'e4'));
    }
  );
}
async function puzzle(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A');
  await d.step(
    ['start', 'Puzzles', 'A'],
    'Choose a chess puzzle',
    'Alice can play or ask for a hint',
    async () => {
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await a.see(H.puzzleFeedBoard);
      await a.see(H.puzzleFeedActionHint);
    }
  );
  return a;
}
async function spectator(d: Director) {
  const a = await puzzle(d),
    b = d.actor('B');
  await d.step(
    ['join', 'Spectating', 'B'],
    'Join after the puzzle starts',
    'Basil sees the host’s board and has no controls to skip it',
    async () => {
      await b.goto(spaceLinkFromLocation(await a.takeAddress()));
      await joinFromLink(b.ui);
      await b.see(H.puzzleFeedBoard);
      await b.absent(H.puzzleFeedActionSkip);
      await a.see(H.puzzleFeedActionHint);
    }
  );
  await d.step(
    ['solve', 'Spectating', 'A'],
    'Use puzzle hints and finish the line',
    'The guest sees the result of the host’s attempt',
    async () => {
      await solveChessPuzzleByHint(a.ui).catch(async (error) => {
        if (!(await a.loc(H.puzzleFeedSummary).isVisible())) throw error;
      });
      await a.see(H.puzzleFeedSummary);
      await b.verify('Watcher sees a solved puzzle', async () => {
        await expect(
          b.page.getByText('Spectating', { exact: true }).first()
        ).toBeVisible();
        await expect(
          b.page.getByText('Solved', { exact: true }).first()
        ).toBeVisible({ timeout: 15000 });
        return 'Spectating · Solved';
      });
      await b.absent(H.puzzleFeedSummaryNext);
    }
  );
  await d.step(
    ['stop', 'Space', 'A'],
    'End the shared puzzle session',
    'The guest is told that hosting ended',
    async () => {
      await stopActiveSpace(a.ui);
      await b.see(H.spaceStopped);
    }
  );
}
async function hints(d: Director) {
  const a = await puzzle(d);
  await d.step(
    ['hint', 'Help', 'A'],
    'Ask for a first hint',
    'The board remains playable with a second hint available',
    async () => {
      await a.hit(H.puzzleFeedActionHint);
      await a.attribute('puzzle-assistant', 'data-observation', 'idea');
      await a.hit(H.puzzleFeedActionHint);
      await a.see(H.puzzleFeedActionHint);
      await a.absent(H.puzzleFeedSummary);
    }
  );
  await d.step(
    ['hint-two', 'Help', 'A'],
    'Request the move',
    'The player can now reveal the solution',
    async () => {
      await a.hit(H.puzzleFeedActionHint);
      await a.see(H.puzzleFeedBoard);
      await a.verify('Reveal action offered', async () => {
        const reveal = a.page.getByRole('button', {
          name: /Reveal and end attempt/i,
        });
        await expect(reveal).toBeVisible();
        return 'Reveal and end attempt';
      });
    }
  );
  await d.step(
    ['reveal', 'Help', 'A'],
    'Reveal the remaining moves',
    'A revealed solution ends the attempt and offers another puzzle',
    async () => {
      await a.page
        .getByRole('button', { name: /Reveal and end attempt/i })
        .click();
      await a.see(H.puzzleFeedSummary);
      await a.see(H.puzzleFeedSummaryNext);
    }
  );
}
type Details = Pick<
  Plan['spec'],
  'id' | 'title' | 'description' | 'sources' | 'states'
> & { roles: string[] };
export function session(details: Details, perform: Plan['perform']): Plan {
  return {
    spec: journey({
      ...details,
      features: [
        'spaces',
        'games',
        'chess',
        details.id.startsWith('puzzle-') ? 'puzzles' : 'sessions',
      ],
      routes: details.id.startsWith('table-')
        ? [...spaceRoutes, '/more/account', '/profile', '/profile/edit']
        : spaceRoutes,
    }),
    perform,
  };
}
export const sessions = [
  session(
    {
      id: 'bot-review',
      title: 'Review a game against the computer',
      description:
        'Check the bot’s reply, resign, inspect the opening and return to the result.',
      roles: ['Player'],
      states: ['playing', 'bot reply', 'resigned', 'review', 'result'],
      sources: [
        'play/game-turns',
        'play/game-session-completion',
        'chess/game-session-board',
        'chess/game-session-play',
        'app-shell/session-return',
      ],
    },
    (d) => reviewBot(d)
  ),
  session(
    {
      id: 'bot-reload',
      title: 'Return to an unfinished game',
      description:
        'Refresh in the middle of a bot game and check the saved position and turn.',
      roles: ['Player'],
      states: ['playing', 'interrupted', 'restored'],
      sources: [
        'play/game-session-interruption',
        'play/unfinished-game-return',
        'journeys/recover-game-session',
        'app-shell/session-return',
      ],
    },
    reopen
  ),
  session(
    {
      id: 'table-draw',
      title: 'Draw with a watcher present',
      description:
        'Two invited players agree a draw. Clara watches the decision from the same space.',
      roles: ['White', 'Black', 'Watcher'],
      states: ['invited', 'ready', 'watching', 'offered', 'drawn'],
      sources: [
        'play/game-session-invitations',
        'play/game-session-readiness',
        'play/game-session-draw-offers',
        'play/game-session-completion',
        'play/space-follows-the-host',
      ],
    },
    (d) => seats(d, agreed)
  ),
  session(
    {
      id: 'table-decline',
      title: 'Keep playing after a draw offer',
      description: 'Decline a hosted draw and continue on the same board.',
      roles: ['White', 'Black'],
      states: ['ready', 'offered', 'declined', 'playing'],
      sources: [
        'play/game-session-draw-offers',
        'play/game-session-readiness',
        'chess/game-session-play',
      ],
    },
    (d) => seats(d, refused)
  ),
  session(
    {
      id: 'puzzle-watch',
      title: 'Join a puzzle already in play',
      description:
        'A guest joins while Alice is solving and watches through the result.',
      roles: ['Solver', 'Watcher'],
      states: ['playing', 'watching', 'solved', 'closed'],
      sources: [
        'play/puzzle-late-watcher',
        'play/puzzle-spectator',
        'play/puzzle-play',
        'play/space-follows-the-host',
      ],
    },
    spectator
  ),
  session(
    {
      id: 'puzzle-help',
      title: 'From a hint to a solution',
      description:
        'Ask for both hint levels before revealing the remaining moves.',
      roles: ['Solver'],
      states: ['first hint', 'second hint', 'revealed', 'summary'],
      sources: [
        'chess/puzzle-controls',
        'play/puzzle-controls',
        'play/solve-show-solution',
        'chess/solve-show-solution',
      ],
    },
    hints
  ),
];
async function offlineBot(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['prepare', 'Offline play', 'A'],
    'Set up a game against the computer',
    'The host can start a local table',
    async () => {
      await prepareGameSession(a.ui);
    }
  );
  await d.step(
    ['disconnect', 'Offline play', 'A'],
    'Start after losing the network',
    'A playable board opens offline',
    async () => {
      await a.page.context().setOffline(true);
      await startGameSession(a.ui);
      await expectGameSessionReady(a.ui);
      await a.see('game-session-board');
      await a.see(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['reply', 'Offline play', 'A'],
    'Move while offline',
    'The bot replies locally and White can play again',
    async () => {
      await playGameSessionE4(a.ui);
      await expectGameSessionBotReply(a.ui);
      await a.see('game-session-review-move-2');
      await a.see(H.statusConnectionMissing);
    }
  );
  const reply = await a.loc('game-session-review-move-2').innerText();
  await d.step(
    ['return', 'Recovery', 'A'],
    'Reconnect after the reply',
    'Both moves are preserved exactly once',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.see('game-session-review-move-1', 'e4');
      await a.see('game-session-review-move-2', reply);
      await a.absent('game-session-review-move-3');
      await a.see('game-session-status', 'Your turn');
    }
  );
}
sessions.push(
  session(
    {
      id: 'offline-bot',
      title: 'A turn without a network',
      description:
        'Start a bot game offline, play a move and check the reply after reconnecting.',
      roles: ['Host'],
      states: ['ready', 'disconnected', 'local play', 'bot reply', 'restored'],
      sources: [
        'play/game-session-offline',
        'play/game-session-connection',
        'app-shell/local-play',
      ],
    },
    offlineBot
  )
);
