import { errors, expect } from '@playwright/test';
import { becomeReady } from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { passThreeHeartsCards } from '@product/app-shell-harness/hearts-trick-journey';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import {
  atFirstLead,
  finalScores,
  playedCards,
  sharedLine,
} from '@product/app-shell-harness/shared-hearts';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { premovesOff } from './actions/annotations';
import { seeMatchMove, seeSessionMove } from './actions/board-moves';
import { opening } from './actions/matches';
import { accounts } from './actions/people';
import { join } from './actions/play';
import { hosting } from './actions/variants';

const board = 'game-session-board-';
const standIn = 'game-session-black-stand-in';
async function privateTable(d: Director, hearts: boolean, single = false) {
  await hosting(d, 'A', accounts);
  const a = d.actor('A');
  await d.step(
    ['table', 'Seats', d.all],
    'Join one space and create a private table',
    'The host can manage open seats and guests can take one',
    async () => {
      await d.together(d.all.slice(1), (v) => join(v, a));
      if (hearts) await openGameSetupInSpace(a.ui, 'hearts', 'vs-human');
      else
        await openGameSetupInSpace(
          a.ui,
          'light-cycles-3',
          'vs-human',
          'light-cycles'
        );
      await a.hit('game-session-create');
      await a.see('game-session-black-choices');
      if (single)
        await a.hit(
          'game-session-options',
          'game-session-option-format-single',
          'game-session-options-close'
        );
      await d.together(d.all.slice(1), (v) => v.see('game-session-take-seat'));
    }
  );
  await d.step(
    ['sit', 'Seats', d.all.slice(1)],
    'Claim seats in order',
    'Each guest has a different seat and may get ready',
    async () => {
      for (const [i, id] of [...d.all.slice(1)].entries()) {
        const v = d.actor(id),
          side = ['black', 'red', 'blue'][i];
        await v.hit('game-session-take-seat');
        await v.see('game-session-' + side + '-you');
        await a.see('game-session-' + side + '-person', v.handle);
      }
    }
  );
  await d.step(
    ['start', 'Seats', d.all],
    'Ready all players and start',
    'Each participant sees their own game controls',
    async () => {
      await d.together(d.all, (p) => becomeReady(p.ui));
      await a.hit('game-session-start');
      await d.together(d.all, (p) =>
        p.see(board + (hearts ? 'pass' : 'arena'))
      );
    }
  );
}
async function pass(d: Director) {
  await privateTable(d, true);
  const b = d.actor('B'),
    context = b.page.context();
  try {
    await d.step(
      ['offline', 'Hearts', 'B'],
      'Take West offline before the pass',
      'Basil loses the connection while the other players retain their hands',
      async () => {
        await context.setOffline(true);
        await b.page.reload();
        await b.see(H.statusConnectionMissing);
        await confirmOffline(d);
        await expect(
          b.page.getByText('Offline', { exact: true }).first()
        ).toBeVisible({ timeout: 15000 });
        await d.together('ACD', (p) => p.see(board + 'pass'));
      }
    );
    await waitForPass(d);
  } finally {
    await context.setOffline(false);
  }
  await reclaim(d);
}
async function waitForPass(d: Director) {
  await d.step(
    ['waiting', 'Hearts', 'ACD'],
    'Pass as South, North and East',
    'Three people have chosen cards. West has no stand-in yet.',
    async () => {
      await d.together('ACD', (p) => passThreeHeartsCards(p.ui));
      await d.together('ACD', async (p) => {
        await p.see(board + 'center', 'Waiting for every player');
        await p.see(board + 'center', d.actor('D').handle);
        await p.absent(standIn);
      });
    }
  );
  await d.step(
    ['stand-in', 'Hearts', 'ACD'],
    'Wait for West’s one-minute absence deadline',
    'All connected players see a stand-in and the first trick can begin',
    async () => {
      await d.together('ACD', async (p) => {
        await expect(p.loc(standIn)).toBeVisible({ timeout: 110000 });
        await p.see(standIn);
        await seeSessionMove(p, 1, 'Cards passed left');
        await expect(p.loc(board + 'center')).not.toContainText(
          'Waiting for every player',
          { timeout: 15000 }
        );
        await p.see(board + 'center');
      });
    }
  );
}
async function reclaim(d: Director) {
  const b = d.actor('B');
  await d.step(
    ['return', 'Hearts', 'B'],
    'Reconnect and reload the West device',
    'The pass is in the move list and West can take back the seat',
    async () => {
      await b.page.reload();
      await b.absent(H.statusConnectionMissing);
      await b.ui.get('board-moves').wait('visible', {
        visibleOr: ['game-session-review-move-1'],
        timeoutMs: 35000,
      });
      await withBoardMoves(b.ui, () =>
        expect(b.loc('game-session-review-move-1')).toContainText(
          'Cards passed left',
          { timeout: 35000 }
        )
      );
      await b.see('game-session-reclaim');
    }
  );
  await d.step(
    ['reclaim', 'Hearts', 'B'],
    'Take back West’s side',
    'Every player sees West back at the table after the same pass',
    async () => {
      await b.hit('game-session-reclaim');
      await d.together(d.all, async (p) => {
        await p.absent(standIn);
        await p.absent(board + 'pass');
        await seeSessionMove(p, 1, 'Cards passed left');
        await p.see(board + 'center');
      });
    }
  );
}
async function confirmOffline(d: Director) {
  const a = d.actor('A');
  await a.hit(H.spaceMembersButton);
  await a.see(H.spaceMembersClose);
  const row = a.page
    .locator('[data-testid^="space-member-row-"]:visible')
    .filter({ hasText: d.actor('B').handle });
  await expect(row).toContainText(/Offline/i, { timeout: 35000 });
  await a.hit(H.spaceMembersClose);
}
async function disconnect(d: Director) {
  await privateTable(d, false);
  const b = d.actor('B');
  const context = b.page.context();
  const round = board + 'round',
    arena = board + 'arena';
  const first = await d.actor('A').loc(round).getAttribute('data-round');
  if (!first) throw Error('Missing round number');
  try {
    await d.step(
      ['lost', 'Trio', 'B'],
      'Take Ember offline and reopen the arena without a network',
      'The other devices still have a live arena',
      async () => {
        await context.setOffline(true);
        await b.page.reload();
        await b.see(H.statusConnectionMissing);
        await d.together('AC', async (p) => {
          await p.see(arena);
          await p.absent(H.statusConnectionMissing);
        });
      }
    );
    await d.step(
      ['riding', 'Trio', 'AC'],
      'Steer the remaining riders and follow Ember',
      'The disconnected rider crashes on both connected boards',
      async () => {
        await d.together('AC', async (p) => {
          await p.loc(arena).press(p.id === 'A' ? 'ArrowUp' : 'ArrowRight');
          await expect(p.loc(arena + '-crash-1')).toBeVisible({
            timeout: 45000,
          });
          await p.see(arena + '-crash-1');
        });
      }
    );
    await d.step(
      ['next', 'Trio', 'AC'],
      'Observe the next round',
      'Both boards progress while Ember remains offline',
      async () => {
        await d.together('AC', async (p) => {
          await expect(p.loc(round)).not.toHaveAttribute('data-round', first, {
            timeout: 50000,
          });
          await p.see(round);
        });
        await b.see(H.statusConnectionMissing);
      }
    );
  } finally {
    await context.setOffline(false);
  }
}
export const away: Plan[] = [
  {
    spec: journey({
      id: 'away-rider',
      title: 'A rider drops out of Trio',
      description:
        'Keep riding in a private three-person arena when Ember goes offline.',
      features: ['games', 'light-cycles', 'presence', 'spaces'],
      roles: ['Comet', 'Ember', 'Nova'],
      routes: spaceRoutes,
      states: ['seated', 'offline', 'crash', 'next round'],
      sources: ['light-cycles/light-cycles-bots-and-modes'],
    }),
    perform: disconnect,
  },

  {
    spec: journey({
      id: 'away-pass',
      title: 'A stand-in passes for West',
      description:
        'Four people sit at one private Hearts table. West disconnects before passing and returns after the deal resumes.',
      features: ['games', 'hearts', 'presence', 'spaces'],
      roles: ['South', 'West', 'North', 'East'],
      routes: spaceRoutes,
      states: ['seated', 'offline', 'three passes', 'stand-in', 'return'],
      sources: ['hearts/hearts-passing'],
    }),
    perform: pass,
  },
];

async function silentBullet(d: Director) {
  const { white, black } = await opening(d, '1+0', accounts);
  const id = await white.loc('multiplayer-game').getAttribute('data-game-id');
  if (!id) throw Error('Missing matched game identity');
  const turn = 'notification-card-chess-multiplayer-turn-' + id;
  await d.step(
    ['inbox', 'Bullet', white.id],
    'Open White’s inbox while Black watches the live board',
    'The all-notifications inbox has no turn card for this one-minute game',
    async () => {
      await white.hit(H.spaceClose, H.tabNotifications);
      await white.see(H.notificationsFilterAll);
      await white.absent(turn);
      await seeMatchMove(black, 2, 'e5');
    }
  );
  await d.step(
    ['warning', 'Bullet', black.id],
    'Watch White’s clock reach the low-time warning',
    'The warning stays on the game board and the daily turn card is absent',
    async () => {
      await expect(black.loc('multiplayer-white-clock')).toHaveAttribute(
        'data-low',
        'true',
        { timeout: 65000 }
      );
      await black.see('multiplayer-white-clock');
      await white.see(H.notificationsFilterAll);
      await white.absent(turn);
    }
  );
  await d.step(
    ['no-reminder', 'Bullet', d.all],
    'Check the inbox throughout the fifteen-second delivery window',
    'Black sees a timeout and White receives no daily turn reminder',
    async () => {
      await Promise.all([
        white.verify('No matching turn notice for 15 seconds', async () => {
          try {
            await white.loc(turn).waitFor({ state: 'visible', timeout: 15000 });
            throw Error('A non-daily turn card appeared');
          } catch (e) {
            if (!(e instanceof errors.TimeoutError)) throw e;
          }
          return 'No turn card appeared';
        }),
        expect(
          black.page.getByText(/White ran out of time/i).first()
        ).toBeVisible({ timeout: 20000 }),
      ]);
      await black.see('multiplayer-announcement', 'You won');
      await white.see(H.notificationsFilterAll);
      await white.absent(turn);
    }
  );
}
away.push({
  spec: journey({
    id: 'silent-bullet',
    title: 'A fast match stays out of the daily inbox',
    description:
      'Compare a signed-in player’s notifications with the other player’s clock through a one-minute timeout.',
    roles: ['Player', 'Opponent'],
    features: ['games', 'matchmaking', 'notifications'],
    routes: [...spaceRoutes, '/notifications'],
    states: ['low time', 'empty inbox', 'timeout'],
    sources: ['play/matched-game-turn-reminders'],
  }),
  perform: silentBullet,
});

away.push({
  spec: journey({
    id: 'no-premove',
    title: 'Wait for the opponent',
    description:
      'Try to play d2–d4 while waiting for Black. Watch both move lists before and after the reply.',
    roles: ['Player', 'Opponent'],
    features: ['games', 'matchmaking', 'chess'],
    routes: spaceRoutes,
    states: ['waiting', 'disabled premoves', 'opponent reply'],
    sources: ['chess/board-premoves'],
  }),
  perform: premovesOff,
});

const heartsBoard = 'game-session-board';
const seatNames = ['South', 'West', 'North', 'East'];
const position = async (p: Player) =>
  (await p.loc(heartsBoard).getAttribute('data-position')) ?? '';
function watchTable<T>(p: Player, read: (position: string) => T) {
  return expect.poll(async () => read(await position(p)), { timeout: 15000 });
}
async function readDeal(d: Director) {
  await privateTable(d, true, true);
  await d.step(
    ['pass', 'Hearts', d.all],
    'Exchange three cards in a one-deal game',
    'All four hands are ready for the opening lead',
    async () => {
      await d.together(d.all, (p) => passThreeHeartsCards(p.ui));
      await d.together(d.all, (p) =>
        p.verify('One deal, ready to play', async () => {
          await watchTable(p, atFirstLead).toBe(true);
          return 'Passing complete';
        })
      );
    }
  );
  const cards = await Promise.all(
    [...d.all].map((id) =>
      d
        .actor(id)
        .page.locator('[data-testid^=game-session-board-card-]:visible')
        .evaluateAll((els) =>
          els.map(
            (el) =>
              (el.getAttribute('data-testid') ?? '').split('-').at(-1) ?? ''
          )
        )
    )
  );
  return sharedLine(await position(d.actor('A')), cards);
}
type Deal = ReturnType<typeof sharedLine>;
async function playTricks(d: Director, deal: Deal, start: number, end: number) {
  for (const [index, play] of deal.line.slice(start, end).entries()) {
    const p = d.actor(d.all[play.seat] ?? '');
    const control = board + 'card-' + play.card;
    await expect
      .poll(async () => playedCards(await position(p)), { timeout: 12000 })
      .toBe(start + index);
    await p.hit(control);
    if (start + index !== 51)
      await expect(p.loc(control)).toBeHidden({ timeout: 10000 });
  }
}
async function sharedVictory(d: Director) {
  const deal = await readDeal(d);
  const last = deal.line.at(-1);
  if (!last) throw Error('Missing last card');
  for (const [start, end] of [
    [0, 16],
    [16, 32],
    [32, 48],
    [48, 51],
  ] as const) {
    await d.step(
      ['tricks-' + end, 'Hearts', d.all],
      end === 51
        ? 'Lead the last trick and leave one card to play'
        : 'Play tricks ' +
            String(1 + start / 4) +
            ' through ' +
            String(end / 4),
      'Every board shows ' + String(end) + ' cards played',
      async () => {
        await playTricks(d, deal, start, end);
        await d.together(d.all, (p) =>
          p.verify('Shared progress', async () => {
            await watchTable(p, playedCards).toBe(end);
            return String(end) + ' cards played';
          })
        );
      }
    );
  }
  const winners = deal.winners.map((i) => seatNames[i]).join(' and ');
  await d.step(
    ['result', 'Shared victory', d.all[last.seat] ?? ''],
    seatNames[last.seat] + ' plays the final card',
    winners +
      ' share the lowest score. All four players see the same two winners.',
    async () => {
      await playTricks(d, deal, 51, 52);
      await d.together(d.all, async (p) => {
        await p.see('game-result-close');
        await p.verify('Final scores agree with the played cards', async () => {
          await watchTable(p, finalScores).toEqual(deal.scores);
          return deal.scores.join(', ');
        });
        await p.see('game-session-status', winners + ' win');
      });
    }
  );
  await resultHistory(d, deal);
}
async function resultHistory(d: Director, deal: Deal) {
  const won = new Set(deal.winners.map((seat) => d.all[seat]));
  await d.step(
    ['history', 'Shared victory', d.all],
    'Open history on every device',
    'Each winner gets one win. The other players get one loss and no wins.',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('game-result-close');
        await p.hit('board-moves');
        await p.hit('game-session-history-stats');
        await p.see('game-history-record');
        const stats = 'game-history-statistics';
        await p.attribute(stats, 'data-wins', won.has(p.id) ? '1' : '0');
        await p.attribute(stats, 'data-losses', won.has(p.id) ? '0' : '1');
        await p.attribute(stats, 'data-draws', '0');
      })
  );
}
away.push({
  spec: journey({
    id: 'shared-hearts',
    title: 'Two winners at one Hearts table',
    description:
      'Four players pass cards and play all thirteen tricks. The director chooses legal cards from the live hands to demonstrate a shared low score.',
    roles: seatNames,
    features: ['games', 'spaces', 'hearts'],
    routes: spaceRoutes,
    states: ['one deal', 'passing', 'tricks', 'shared victory', 'history'],
    sources: ['play/shared-victories'],
  }),
  perform: sharedVictory,
});
