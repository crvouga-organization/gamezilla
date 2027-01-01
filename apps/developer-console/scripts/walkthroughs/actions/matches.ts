import { expect } from '@playwright/test';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import {
  PLAY_E4,
  PLAY_E5,
} from '@product/app-shell-harness/multiplayer-journey';
import {
  blockedPool,
  journey,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import {
  chessMatch,
  duels,
  lines,
  noticeJourneys,
} from '@product/experience-harness/chess';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { noMatchMove, seeMatchMove, selectMatchMove } from './board-moves';
import { confirmDailyPawn, dailyOpening, playLine } from './chess-line';
import { find } from './games';
import { seeSearchClock } from './match-board';
import { accounts, friends, privacy } from './people';
import { formMatch, host, queue } from './play';
import { hosting } from './variants';

const gameBoard = 'multiplayer-game';
async function opponents(
  d: Director,
  clock = '5+0',
  prepare?: typeof accounts,
  stakes?: 'rated'
) {
  await hosting(d, d.all, prepare);
  await queue(d, d.all, clock, stakes);
  return formMatch(d, 'B');
}
export async function opening(
  d: Director,
  clock?: string,
  prepare?: typeof accounts,
  stakes?: 'rated'
) {
  const { white, black } = await opponents(d, clock, prepare, stakes);
  await d.step(
    ['opening', 'Opening', white.id + black.id],
    'Play e4 and e5',
    'Both players see the opening moves in order',
    async () => {
      await PLAY_E4(white.ui);
      await PLAY_E5(black.ui);
      await d.together(d.all, (p) =>
        withBoardMoves(p.ui, async () => {
          await p.see('multiplayer-move-1', 'e4');
          await p.see('multiplayer-move-2', 'e5');
        })
      );
    }
  );
  return { white, black };
}
export async function command(p: Player, id: string) {
  if (!(await p.loc(id).isVisible())) await p.hit('multiplayer-open-commands');
  await p.hit(id);
}
async function offer(
  d: Director,
  from: Player,
  to: Player,
  kind: 'draw' | 'rematch'
) {
  await d.step(
    [
      'offer-' + kind + '-' + from.id,
      kind === 'draw' ? 'Draw' : 'Rematch',
      from.id,
    ],
    from.meta.name + ' offers a ' + kind,
    'Only the other player can answer',
    async () => {
      await command(from, 'multiplayer-offer-' + kind);
      await to.see('multiplayer-accept-' + kind);
      await to.see('multiplayer-decline-' + kind);
      await from.absent('multiplayer-accept-' + kind);
      await from.see('multiplayer-' + kind + '-offered');
    }
  );
}
async function decline(
  d: Director,
  from: Player,
  to: Player,
  kind: 'draw' | 'rematch'
) {
  await d.step(
    ['decline-' + kind, 'Decisions', to.id],
    'Decline the ' + kind,
    'Both sides clear the unanswered offer',
    async () => {
      await to.hit('multiplayer-decline-' + kind);
      await from.absent('multiplayer-' + kind + '-offered');
      await to.absent('multiplayer-accept-' + kind);
      await d.together(d.all, (p) =>
        p.attribute(
          gameBoard,
          'data-outcome',
          kind === 'draw' ? 'ongoing' : 'draw'
        )
      );
    }
  );
}
async function agreement(d: Director, reject = false) {
  const { white, black } = await opening(d);
  const game = await white.loc(gameBoard).getAttribute('data-game-id');
  if (!game) throw Error('Missing game identity');
  if (reject) {
    await offer(d, white, black, 'draw');
    await decline(d, white, black, 'draw');
  }
  await offer(d, black, white, 'draw');
  await d.step(
    ['agreed', 'Draw', white.id],
    'Agree to a draw',
    'Both boards finish by agreement and offer a rematch',
    async () => {
      await white.hit('multiplayer-accept-draw');
      await d.together(d.all, async (p) => {
        await p.attribute(gameBoard, 'data-outcome', 'draw');
        await p.see('multiplayer-announcement', 'draw');
        await p.see('game-result-close');
        await p.see('multiplayer-announcement', 'agreement');
      });
    }
  );
  await d.step(
    ['result-board', 'Next game', d.all],
    'Dismiss the two result cards',
    'Both players can ask to play again',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('game-result-close');
        await p.absent('game-result-close');
        await p.see('multiplayer-offer-rematch');
      })
  );
  return { white, black, game };
}
async function rematch(d: Director) {
  const { white, black, game } = await agreement(d);
  await offer(d, white, black, 'rematch');
  await decline(d, white, black, 'rematch');
  await offer(d, black, white, 'rematch');
  await d.step(
    ['swapped', 'Rematch', white.id],
    'Accept the return game',
    'A new match swaps the colours and resets the move list',
    async () => {
      await white.hit('multiplayer-accept-rematch');
      await d.together(d.all, async (p) => {
        await p.attribute(gameBoard, 'data-outcome', 'ongoing');
        await p.see('multiplayer-colour', p === white ? 'Black' : 'White');
        await p.see(gameBoard, '5+0');
        await noMatchMove(p, 1);
      });
      const next = await white.loc(gameBoard).getAttribute('data-game-id');
      if (!next || next === game) throw Error('Rematch reused game identity');
      await black.attribute(gameBoard, 'data-game-id', next);
    }
  );
  await d.step(
    ['restart', 'Rematch', black.id],
    'Play as White this time',
    'The opening move belongs to the new game',
    async () => {
      await PLAY_E4(black.ui);
      await seeMatchMove(white, 1, 'e4');
    }
  );
}
async function newOpponent(d: Director) {
  const { white, black } = await agreement(d, true);
  await offer(d, white, black, 'rematch');
  await d.step(
    ['replace', 'Next game', white.id],
    'White searches for someone else',
    'The rematch ends and Black stays on the drawn game.',
    async () => {
      await white.hit('multiplayer-new-opponent');
      await seeSearchClock(white, '5+0');
      await white.absent('multiplayer-rematch-offered');
      await black.absent('multiplayer-accept-rematch');
      await black.absent('multiplayer-decline-rematch');
      await black.absent('multiplayer-waiting');
      await black.attribute(gameBoard, 'data-outcome', 'draw');
    }
  );
}
async function review(d: Director) {
  const { white, black } = await opening(d);
  await d.step(
    ['flip', 'View', white.id],
    'Turn White’s board around',
    'Only the local board rotates. Both players now have black pieces nearest.',
    async () => {
      await command(white, 'multiplayer-flip-board');
      await d.together(d.all, (p) =>
        p.attribute('multiplayer-seat-near', 'data-side', 'black')
      );
    }
  );
  await d.step(
    ['past', 'Move history', white.id],
    'Select the first move',
    'One player reviews e4 while the other sees e5',
    async () => {
      await selectMatchMove(white, 1);
      await white.see('multiplayer-reviewing', 'e4');
      await black.absent('multiplayer-reviewing');
      await white.attribute('multiplayer-move-1', 'aria-current', 'step');
    }
  );
  await d.step(
    ['current', 'Move history', white.id],
    'Return to live play',
    'White can move from the latest position',
    async () => {
      await white.hit('multiplayer-return-to-current');
      await white.absent('multiplayer-reviewing');
      await white.see('multiplayer-move-2', 'e5');
      await white.attribute('multiplayer-move-2', 'aria-current', 'step');
      await white.see('multiplayer-moves-close', 'Back to the game');
      await white.hit('multiplayer-moves-close');
      await white.absent('multiplayer-moves-close');
      await white.attribute(gameBoard, 'data-can-move', 'true');
    }
  );
}
async function daily(d: Director) {
  const { white, black } = await opponents(d, '1d');
  await dailyOpening(d, white, black);
  const key = await white.loc(gameBoard).getAttribute('data-game-id');
  if (!key) throw Error('No daily game');
  await d.step(
    ['reload', 'Daily game', white.id],
    'Reload the daily game',
    'The same game and turn survive a page reload',
    async () => {
      await white.page.reload();
      await d.together(d.all, async (p) => {
        await seeMatchMove(p, 2, 'e5');
        await p.attribute(gameBoard, 'data-game-id', key);
        await p.attribute(gameBoard, 'data-can-move', String(p !== black));
      });
    }
  );
}
async function firstMove(d: Director) {
  const { white, black } = await opponents(d);
  await d.step(
    ['one-move', 'Opening', white.id],
    'Make just the first move',
    'Abort remains possible until both sides move',
    async () => {
      await PLAY_E4(white.ui);
      await seeMatchMove(black, 1, 'e4');
      await command(white, 'multiplayer-abort');
      await white.see('multiplayer-cancel');
    }
  );
  await d.step(
    ['keep', 'Opening', white.id],
    'Choose Keep playing',
    'The position remains intact for both players',
    async () => {
      await white.hit('multiplayer-cancel');
      await white.absent('multiplayer-confirm');
      await d.together(d.all, (p) =>
        p.attribute(gameBoard, 'data-outcome', 'ongoing')
      );
    }
  );
  await d.step(
    ['abort', 'Opening', white.id],
    'Abort before Black moves',
    'Neither player is offered a rematch or awarded the game',
    async () => {
      await command(white, 'multiplayer-abort');
      await white.hit('multiplayer-confirm', 'multiplayer-dismiss');
      await d.together(d.all, async (p) => {
        await p.attribute(gameBoard, 'data-outcome', 'aborted');
        await p.see('multiplayer-announcement', 'aborted');
        await p.absent('multiplayer-offer-rematch');
      });
    }
  );
}
export const matches: Plan[] = [
  {
    spec: journey({
      id: 'four-clock',
      title: 'Four players choose the same clock',
      description:
        'Four Quoridor players choose 5+0 and join one match with distinct seats.',
      features: ['matchmaking', 'games'],
      roles: ['Host', 'Second host', 'Third host', 'Fourth host'],
      states: ['eligible', 'waiting', 'matched'],
      routes: spaceRoutes,
      sources: ['play/four-seat-clock-choices'],
    }),
    async perform(d) {
      await find(d, 'quoridor-four', 'quoridor');
    },
  },
  { spec: chessMatch(duels.newOpponent), perform: newOpponent },
  { spec: chessMatch(duels.rematch), perform: rematch },
  { spec: chessMatch(duels.review), perform: review },
  { spec: chessMatch(duels.firstMove), perform: firstMove },
  { spec: chessMatch(duels.daily), perform: daily },
];
async function record(d: Director) {
  const { white, black } = await agreement(d);
  await d.step(
    ['inspect', 'Game record', d.all],
    'Open both copies of the game record',
    'Each player can copy a record with e4, e5, the agreed result and the same final position',
    async () => {
      await d.together(d.all, async (p) => {
        await p.hit('multiplayer-open-moves');
        await p.hit('multiplayer-open-record');
        await p.see('multiplayer-copy-game-record');
        await p.see('multiplayer-copy-final-position');
        await p.see('multiplayer-game-record', 'e4');
        await p.see('multiplayer-game-record', 'e5');
        await p.see('multiplayer-game-record', '1/2-1/2');
        await p.see('multiplayer-final-position', '4p3/4P3');
      });
      await black.verify('Identical final position', async () => {
        const first = await white.loc('multiplayer-final-position').innerText();
        expect(await black.loc('multiplayer-final-position').innerText()).toBe(
          first
        );
        return first;
      });
    }
  );
  await d.step(
    ['copy', 'Game record', white.id],
    'Copy the record from White’s board',
    'The copy acknowledgement appears for White',
    async () => {
      await white.page.bringToFront();
      await white.page.context().grantPermissions(['clipboard-write'], {
        origin: new URL(white.page.url()).origin,
      });
      await white.loc('multiplayer-copy-game-record').press('Enter');
      await white.verify('Record copied', async () => {
        const label = white.page
          .getByText('Game record copied', { exact: true })
          .first();
        await expect(label).toBeVisible();
        return label.innerText();
      });
    }
  );
}
matches.push({ spec: chessMatch(duels.record), perform: record });

matches.push({
  spec: blockedPool,
  async perform(d) {
    await accounts(d);
    await friends(d);
    await privacy(d, true);
    const a = d.actor('A'),
      b = d.actor('B'),
      c = d.actor('C');
    await d.step(
      ['separate', 'Matchmaking', d.all],
      'Start three independent spaces',
      'Each player controls a separate space',
      () => d.together(d.all, host)
    );
    await queue(d, d.all);
    await d.step(
      ['apart', 'Matchmaking', 'B'],
      'Enter the same pool as Alice',
      'The block keeps both players waiting',
      async () => {
        await b.hit('multiplayer-find');
        await d.together('AB', (p) => p.see('multiplayer-waiting'));
        await d.together('AB', (p) => p.absent(gameBoard));
      }
    );
    await d.step(
      ['stop', 'Matchmaking', 'A'],
      'Cancel Alice’s search',
      'Basil can still be matched',
      async () => {
        await a.hit(H.navBack);
        await a.see(H.gameChoices);
        await b.see('multiplayer-waiting');
      }
    );
    await d.step(
      ['eligible', 'Matchmaking', 'C'],
      'Enter as Clara',
      'Only Basil and Clara share the resulting game',
      async () => {
        await c.hit('multiplayer-find');
        await b.see(gameBoard);
        const id = await b.loc(gameBoard).getAttribute('data-game-id');
        if (!id) throw Error('No shared game ID');
        await c.attribute(gameBoard, 'data-game-id', id);
        await a.absent(gameBoard);
        await a.see(H.gameChoices);
      }
    );
  },
});

for (const script of lines)
  matches.push({
    spec: chessMatch(script),
    perform: async (d) => playLine(d, script, await opponents(d)),
  });

async function notices(d: Director, result: boolean) {
  const { white, black } = await opponents(d, '1d', accounts);
  const id = await white.loc(gameBoard).getAttribute('data-game-id');
  if (!id) throw Error('Missing daily game ID');
  const turn = 'notification-card-chess-multiplayer-turn-' + id;
  const ended = 'notification-card-chess-multiplayer-result-' + id;
  const inbox = async (p: Player) => {
    await p.hit(H.spaceClose);
    await p.hit(H.tabNotifications);
    await p.see(H.notificationsFilterAll);
  };
  await d.step(
    ['inbox', 'Daily game', black.id + 'C'],
    'Open the inbox on Black’s device and on Clara’s',
    'Neither sees the other player’s turn',
    () =>
      d.together(black.id + 'C', async (p) => {
        await inbox(p);
        await p.absent(turn);
        await p.absent(ended);
      })
  );
  await d.step(
    ['notify', 'Daily game', white.id],
    result
      ? 'Abort before the first move'
      : 'Play e4 while Black checks the inbox',
    result
      ? 'Both players see the abort and Clara receives nothing'
      : 'Only Black has a turn notice',
    async () => {
      if (result) {
        await command(white, 'multiplayer-abort');
        await white.hit('multiplayer-confirm', 'multiplayer-dismiss');
        await white.attribute(gameBoard, 'data-outcome', 'aborted');
        if (await white.loc('game-result-close').isVisible())
          await white.hit('game-result-close');
      } else {
        await confirmDailyPawn(white, 'e4');
        await seeMatchMove(white, 1, 'e4');
      }
      await black.see(
        result ? ended : turn,
        result ? 'was aborted' : 'your turn'
      );
      await inbox(white);
      if (result) await white.see(ended, 'was aborted');
      await white.absent(turn);
      await d.actor('C').absent(turn);
      await d.actor('C').absent(ended);
    }
  );
}
for (const spec of noticeJourneys)
  matches.push({
    spec,
    perform: (d) => notices(d, spec.id === 'daily-result'),
  });
