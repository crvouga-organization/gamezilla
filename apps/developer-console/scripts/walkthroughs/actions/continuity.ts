import {
  playGameSessionE4,
  resignGameSession,
  startReadyGame,
} from '@product/app-shell-harness/game-session-journey';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import { tapFindOpponent } from '@product/app-shell-harness/multiplayer-journey';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { expect } from '@playwright/test';
import { opening } from './matches';
import { accounts } from './people';
import { join, presence, queue } from './play';
import { seats } from './sessions';
import { hosting } from './variants';

const profiles = [
  ...spaceRoutes,
  '/more/account',
  '/sso-callback',
  '/profile',
  '/profile/edit',
];
export const continuity: Plan[] = [
  {
    spec: journey({
      id: 'queue-return',
      title: 'Matched while offline',
      description:
        'Alice loses her connection while looking for an opponent. Basil joins the pool and Alice reconnects to their game.',
      features: ['spaces', 'matchmaking', 'games', 'recovery'],
      roles: ['Waiting player', 'Opponent'],
      routes: profiles,
      states: [
        'private wait',
        'widening range',
        'offline',
        'stop disabled',
        'matched',
        'reconnected',
      ],
      sources: [
        'matchmaking/waits-after-time-away',
        'matchmaking/availability-and-details',
        'matchmaking/rating-ranges',
      ],
    }),
    perform: queueReturn,
  },
];
async function privateWait(d: Director, a: Player, b: Player) {
  await d.step(
    ['search', 'Matchmaking', 'A'],
    'Watch the rating range grow',
    'Alice sees her own rating and widening search. Basil cannot see her wait.',
    async () => {
      await a.see('multiplayer-search-rating', '1500');
      await a.see('multiplayer-search-seat', a.handle);
      await a.verify(
        'The search radius grows in ten-point steps up to 400',
        async () => {
          const range = a.loc('multiplayer-waiting-range');
          const read = async () =>
            Number((await range.innerText()).match(/±(\d+)/)?.[1]);
          const first = await read();
          expect(first).toBeGreaterThanOrEqual(50);
          await expect.poll(read, { timeout: 10000 }).toBeGreaterThan(first);
          const next = await read();
          expect(next).toBeLessThanOrEqual(400);
          expect((next - first) % 10).toBe(0);
          return '±' + first + ' → ±' + next;
        }
      );
      await b.see('multiplayer-find');
      await b.absent('multiplayer-waiting');
      await b.verify('No opponent name before matching', async () => {
        await expect(
          b.page.getByText(a.handle).filter({ visible: true })
        ).toHaveCount(0);
        return 'Alice’s name is private';
      });
    }
  );
}
async function queueReturn(d: Director) {
  await hosting(d, d.all, accounts);
  await queue(d, d.all);
  const a = d.actor('A'),
    b = d.actor('B');
  await privateWait(d, a, b);
  await d.step(
    ['offline', 'Connection', 'A'],
    'Disconnect Alice’s browser',
    'Her search stays open and she cannot stop it while offline',
    async () => {
      await a.page.context().setOffline(true);
      await a.see('multiplayer-waiting-offline', 'still find a match offline');
      await a.verify('Stop is disabled', async () => {
        await expect(a.loc('multiplayer-stop')).toBeDisabled();
        return 'Disabled';
      });
      await b.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['away', 'Matchmaking', 'B'],
    'Basil enters the same pool',
    'Only Basil sees the match while Alice is offline',
    async () => {
      await tapFindOpponent(b.ui);
      await b.see('multiplayer-game');
      await b.attribute('multiplayer-game', 'data-outcome', 'ongoing');
      await a.see('multiplayer-waiting-offline');
      await a.absent('multiplayer-game');
    }
  );
  await d.step(
    ['return', 'Connection', 'A'],
    'Reconnect Alice',
    'Alice opens the same game as Basil without starting a second search',
    async () => {
      const game = await b.loc('multiplayer-game').getAttribute('data-game-id');
      if (!game) throw Error('Missing match identity');
      await a.page.context().setOffline(false);
      await d.together('AB', async (p) => {
        await p.see('multiplayer-game');
        await p.attribute('multiplayer-game', 'data-game-id', game);
        await p.absent('multiplayer-waiting-offline');
        await p.absent('multiplayer-stop');
      });
    }
  );
}
continuity.push({
  spec: journey({
    id: 'seat-race',
    title: 'Two guests, one seat',
    description:
      'Alice closes and reopens Black using the keyboard. Basil and Clara compete for the seat, then the winner releases it to the other guest.',
    roles: ['Host', 'First guest', 'Second guest'],
    features: ['games', 'spaces', 'accessibility'],
    routes: profiles,
    states: [
      'closed seat',
      'open seat',
      'simultaneous claims',
      'one owner',
      'released',
      'reclaimed',
    ],
    sources: [
      'spaces/spaces',
      'games/game-session-open-places',
      'games/game-session-sides',
      'games/game-session-accessibility',
    ],
  }),
  perform: seatRace,
});
const black = 'game-session-black-';
async function keyboardChoice(d: Director, choice: 'open' | 'close') {
  const closed = choice === 'close',
    label = closed ? 'Closed seat' : 'Open seat';
  const a = d.actor('A');
  await d.step(
    ['seat-' + choice, 'Table game', 'A'],
    closed ? 'Close Black with the keyboard' : 'Reopen Black with the keyboard',
    closed
      ? 'Neither guest can take a closed seat'
      : 'Both guests may claim the same open seat',
    async () => {
      await enter(a, black + 'choices');
      await enter(a, black + choice);
      await d.together(d.all, (p) => p.see(black + 'person', label));
      await d.together('BC', (p) =>
        closed ? p.absent(black + 'choices') : p.see(black + 'choices')
      );
    }
  );
}
async function enter(p: Player, id: string) {
  await p.verify('Reach ' + id + ' with Tab', async () => {
    const item = p.loc(id);
    await expect(item).toBeVisible();
    for (let n = 0; n < 45; n++) {
      if (await item.evaluate((el) => el === document.activeElement))
        return 'Focused';
      await p.page.keyboard.press('Tab');
    }
    throw Error('Tab did not reach ' + id);
  });
  await p.page.keyboard.press('Enter');
}
async function owner(d: Director, winner: Player, other: Player) {
  await d.together(d.all, (p) => p.see(black + 'person', winner.handle));
  await winner.see(black + 'you');
  await other.absent(black + 'you');
  await other.absent(black + 'choices');
  await other.absent('game-session-ready');
}
async function prepareTable(d: Director) {
  await hosting(d, 'A', accounts);
  const a = d.actor('A');
  await d.step(
    ['join', 'Space', 'BC'],
    'Join the host together',
    'Both guests enter the same space',
    () => d.together('BC', (p) => join(p, a))
  );
  await d.step(
    ['setup', 'Table game', 'A'],
    'Set up chess with people',
    'Everyone sees the host on White',
    async () => {
      await openGameSetupInSpace(a.ui, 'chess', 'vs-human');
      await a.absent('game-session-connection-needed');
      await a.hit('game-session-create');
      await d.together(d.all, (p) =>
        p.see('game-session-white-person', a.handle)
      );
    }
  );
}
async function seatRace(d: Director) {
  await prepareTable(d);
  const a = d.actor('A'),
    b = d.actor('B'),
    c = d.actor('C');
  await keyboardChoice(d, 'close');
  await keyboardChoice(d, 'open');
  await d.step(
    ['select', 'Table game', 'BC'],
    'Inspect the open seat',
    'Each guest has the option to sit here',
    () =>
      d.together('BC', async (p) => {
        await p.hit(black + 'choices');
        await p.see(black + 'claim');
      })
  );
  await d.step(
    ['race', 'Table game', 'BC'],
    'Claim Black at the same time',
    'All three devices show exactly one owner',
    async () => {
      await d.together('BC', (p) => p.hit(black + 'claim'));
      const name = a.loc(black + 'person');
      await expect(name).toContainText(new RegExp(b.handle + '|' + c.handle));
      if ((await name.innerText()).includes(b.handle)) await owner(d, b, c);
      else await owner(d, c, b);
    }
  );
  const [first, next] = (await b.loc(black + 'you').isVisible())
    ? ([b, c] as const)
    : ([c, b] as const);
  await d.step(
    ['release', 'Table game', first.id],
    'Give up the seat',
    'All three see Black become available again',
    async () => {
      await first.hit(black + 'choices', black + 'release');
      await d.together(d.all, (p) => p.see(black + 'person', 'Open seat'));
    }
  );
  await d.step(
    ['reclaim', 'Table game', next.id],
    'Let the other guest take Black',
    'The new owner is the only guest with readiness controls',
    async () => {
      if (!(await next.loc(black + 'claim').isVisible()))
        await next.hit(black + 'choices');
      await next.see(black + 'claim');
      await next.hit(black + 'claim');
      await owner(d, next, first);
      await next.see('game-session-ready');
    }
  );
}

continuity.push({
  spec: journey({
    id: 'table-return',
    title: 'Reconnect to the table',
    description:
      'Basil loses his connection while Alice plays e4. On return he sees the same position, can resign, and leaves before Alice requests a rematch.',
    features: ['games', 'spaces', 'recovery'],
    roles: ['Host', 'Returning guest'],
    states: [
      'playing',
      'offline',
      'move while away',
      'reconnected',
      'resigned',
      'left',
      'rematch',
      'open seat',
    ],
    routes: profiles,
    sources: [
      'games/game-session-away',
      'games/game-session-rematch',
      'spaces/space-guest-leave',
    ],
  }),
  perform: (d) => seats(d, returnToTable),
});
async function returnToTable(d: Director, a: Player, b: Player) {
  await d.step(
    ['start', 'Table game', 'A'],
    'Start the game',
    'Both players see the board and White moves first',
    async () => {
      await startReadyGame(a.ui);
      await d.together(d.all, (p) => p.see('game-session-board'));
      await a.see('game-session-status', 'Your turn');
    }
  );
  await d.step(
    ['offline', 'Connection', 'B'],
    'Take Basil offline',
    'Only Basil loses his connection',
    async () => {
      await b.page.context().setOffline(true);
      await b.see(H.statusConnectionMissing);
      await a.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['move', 'Table game', 'A'],
    'Advance the king pawn',
    'Only Alice sees the move while Basil is away',
    async () => {
      await playGameSessionE4(a.ui);
      await a.see('game-session-review-move-1', 'e4');
      await b.absent('game-session-review-move-1');
    }
  );
  await d.step(
    ['online', 'Connection', 'B'],
    'Reconnect Basil',
    'Both devices show e4 and Black can continue the game',
    async () => {
      await b.page.context().setOffline(false);
      await b.absent(H.statusConnectionMissing);
      await d.together(d.all, (p) => p.see('game-session-review-move-1', 'e4'));
      await b.see('game-session-status', 'Your turn');
    }
  );
  await d.step(
    ['resign', 'Table game', 'B'],
    'Resign as Black',
    'Both players see White win with the same move on record',
    async () => {
      await resignGameSession(b.ui);
      await d.together(d.all, async (p) => {
        await p.see('game-session-status', 'White wins by resignation');
        await p.see('game-session-review-move-1', 'e4');
      });
    }
  );
  await departedRematch(d, a, b);
}
async function departedRematch(d: Director, a: Player, b: Player) {
  await d.step(
    ['leave', 'Space', 'B'],
    'Basil leaves the space',
    'Only the host remains at the table',
    async () => {
      await d.together('AB', async (p) => {
        if (await p.loc('game-result-close').isVisible())
          await p.hit('game-result-close');
      });
      await b.hit(H.spaceLeave, H.spaceLeaveConfirm, H.spaceMutationDismiss);
      await b.see(H.spaceJoin);
      await presence(a, 1);
      await a.hit(H.spaceMembersClose, H.spaceActivityButton);
      await a.see(H.spaceActivityList, b.handle + ' left');
    }
  );
  await d.step(
    ['rematch', 'Table game', 'A'],
    'Request a rematch',
    'Alice switches to Black, White is open, and neither a prior move nor an invitation carries over',
    async () => {
      await a.hit(H.spaceActivityClose, 'game-session-rematch');
      await a.see('game-session-white-person', 'Open seat');
      await a.see('game-session-black-person', a.handle);
      await a.absent('game-session-white-invited');
      await a.absent('game-session-review-move-1');
      await b.see(H.spaceJoin);
      await b.absent('game-session-board');
    }
  );
}

continuity.push({
  spec: journey({
    id: 'knight-keys',
    title: 'Play a knight using the keyboard',
    description:
      'After e4 and e5, White uses Tab, arrow keys and Enter to play Nf3 and offer a draw. Black sees both decisions.',
    roles: ['Player', 'Opponent'],
    routes: spaceRoutes,
    features: ['matchmaking', 'games', 'accessibility'],
    states: [
      'keyboard focus',
      'selected',
      'legal destinations',
      'turn changed',
      'draw offer',
    ],
    sources: [
      'chess/multiplayer-accessibility',
      'chess-board/board-accessibility',
      'games/matched-game-accessibility',
    ],
  }),
  perform: knightKeys,
});
const cell = 'multiplayer-board-square-';
async function focusKnight(white: Player) {
  const keys = white.page.keyboard;
  await white.verify(
    'Tab and arrow keys reach the white knight on g1',
    async () => {
      const focus = white.page.locator('[data-square]:focus');
      for (let i = 0; i < 45; i++) {
        if (await focus.count()) break;
        await keys.press('Tab');
      }
      const at = await focus.getAttribute('data-square');
      if (!at || !/^[a-h][1-8]$/.test(at)) throw Error('Cannot focus a square');
      const dx = 'g'.charCodeAt(0) - at.charCodeAt(0);
      for (let i = 1; i < Number(at[1]); i++) await keys.press('ArrowDown');
      for (let i = 0; i < Math.abs(dx); i++)
        await keys.press(dx < 0 ? 'ArrowLeft' : 'ArrowRight');
      const knight = white.loc(cell + 'g1');
      await expect(knight).toBeFocused();
      await expect(knight).toHaveAccessibleName(/knight/i);
      return (await knight.getAttribute('aria-label')) ?? '';
    }
  );
}
async function knightKeys(d: Director) {
  const { white, black: opponent } = await opening(d);
  const keys = white.page.keyboard;
  await d.step(
    ['select', 'Keyboard play', white.id],
    'Tab to the board, select g1 with Enter',
    'The selected knight and its legal destination have accessible labels. Black sees no move yet.',
    async () => {
      await focusKnight(white);
      await keys.press('Enter');
      await white.attribute(cell + 'g1', 'aria-pressed', 'true');
      await white.verify('f3 is labelled as a legal destination', async () => {
        const target = white.loc(cell + 'f3');
        await expect(target).toHaveAccessibleName(/f3.*Legal destination/i);
        return (await target.getAttribute('aria-label')) ?? '';
      });
      await opponent.absent('multiplayer-move-3');
    }
  );
  await d.step(
    ['move', 'Keyboard play', white.id],
    'Move to f3 using arrows and Enter',
    'Nf3 appears once on both boards. Only Black can move.',
    async () => {
      for (const k of ['ArrowUp', 'ArrowUp', 'ArrowLeft']) await keys.press(k);
      await expect(white.loc(cell + 'f3')).toBeFocused();
      await keys.press('Enter');
      await d.together(d.all, async (p) => {
        await p.see('multiplayer-move-3', 'Nf3');
        await p.absent('multiplayer-move-4');
        await p.attribute(
          'multiplayer-game',
          'data-can-move',
          String(p === opponent)
        );
      });
    }
  );
  await d.step(
    ['offer', 'Keyboard play', white.id],
    'Send a draw offer with Tab and Enter',
    'Only the opponent can accept or decline',
    async () => {
      if (!(await white.loc('multiplayer-offer-draw').isVisible()))
        await enter(white, 'multiplayer-open-commands');
      await enter(white, 'multiplayer-offer-draw');
      await opponent.see('multiplayer-accept-draw');
      await opponent.see('multiplayer-decline-draw');
      await white.absent('multiplayer-accept-draw');
    }
  );
}
