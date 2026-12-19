import * as session from '@libs/runtime-harness-ts/game-session-journey';
import {
  hostSpace,
  stopActiveSpace,
} from '@libs/runtime-harness-ts/journey-gestures';
import { spaceLinkFromLocation } from '@libs/runtime-harness-ts/journey-types';
import * as match from '@libs/runtime-harness-ts/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@libs/runtime-harness-ts/multiplayer-time-control-gesture';
import { joinFromLink } from '@libs/runtime-harness-ts/space-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import { expect } from '@playwright/test';
import type { Director, Player } from './director';
export async function host(p: Player) {
  await hostSpace(p.ui);
  await p.see(H.gameMenu('chess'));
  await p.see(H.spaceStop);
}
export async function join(p: Player, owner: Player) {
  await p.goto(spaceLinkFromLocation(owner.page.url()));
  await joinFromLink(p.ui);
  await p.see(H.gameMenu('chess'));
  await p.see(H.spaceLeave);
  await p.absent(H.spaceStop);
}
export async function presence(p: Player, total: number) {
  await p.hit(H.spaceMembersButton);
  await p.see(H.spaceMembersClose);
  await p.verify('Present people: ' + total, async () => {
    await expect(p.loc(H.spacePresenceCount)).toHaveText(String(total), {
      timeout: 15000,
    });
    const rows = p.page.locator('[data-testid^=space-member-row-]:visible');
    await expect(rows).toHaveCount(total);
    return (await rows.allInnerTexts()).join(' • ');
  });
}
export async function table(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['invite', 'Table game', 'A'],
    'Offer the black pieces to Basil',
    'The invitation names the creator and appears on the second device',
    async () => {
      await session.inviteToBlack(a.ui);
      await session.expectInvitationToBlack(await session.readWhiteName(a.ui))(
        b.ui
      );
      await b.see('game-session-black-accept');
    }
  );
  await d.step(
    ['seat', 'Table game', 'B'],
    'Take the black seat',
    'The host sees the same person in the black seat',
    async () => {
      await session.acceptBlack(b.ui);
      await a.see(
        'game-session-black-person',
        await session.readOwnBlackName(b.ui)
      );
    }
  );
  await d.step(
    ['ready', 'Table game', 'AB'],
    'Confirm both players are ready',
    'Only Alice may start',
    async () => {
      await d.together('AB', (p) => session.becomeReady(p.ui));
      await a.see('game-session-startable', 'Ready to start');
      await b.absent('game-session-start');
    }
  );
  await playTable(d, a, b);
}
async function playTable(d: Director, a: Player, b: Player) {
  await d.step(
    ['start', 'Table game', 'A'],
    'Start the game',
    'Each player faces their own pieces',
    async () => {
      await session.startReadyGame(a.ui);
      await d.together('AB', async (p) => {
        await p.see('game-session-board');
        await session.expectBoardFacing(p === a ? 'white' : 'black')(p.ui);
      });
    }
  );
  await d.step(
    ['move', 'Table game', 'A'],
    'Advance the king pawn',
    'Basil sees e4 in the move list',
    async () => {
      await session.playGameSessionE4(a.ui);
      await b.see('game-session-review-move-1', 'e4');
    }
  );
  await d.step(
    ['resign', 'Table game', 'B'],
    'Resign and review the result',
    'Both seats agree on the winner and reason',
    async () => {
      await session.resignGameSession(b.ui);
      await d.together('AB', (p) =>
        p.see('game-session-status', 'White wins by resignation')
      );
    }
  );
}
export async function menu(p: Player) {
  const id = new URL(p.page.url()).pathname.split('/').at(-1);
  if (!id) throw Error('Expected open space');
  const lobby = p.loc(H.spaceLobbyCard(id));
  const choices = p.loc(H.gameMenu('chess'));

  if (await p.loc('game-result-close').isVisible())
    await p.hit('game-result-close');
  for (let n = 0; n < 5; n++) {
    if (await lobby.isVisible()) {
      await lobby.click();
      await choices.waitFor({ state: 'visible' });
      break;
    }
    if (await choices.isVisible()) break;
    const before = (await p.loc('game-session-board').isVisible())
      ? 'game-session-board'
      : (await p.loc('game-session-create').isVisible())
        ? 'game-session-create'
        : H.gameChoices;
    await p.hit(H.navBack);
    await p
      .loc(before)
      .filter({ visible: true })
      .first()
      .waitFor({ state: 'hidden' });
    await choices
      .or(p.loc(H.gameChoices))
      .or(p.loc('game-session-create'))
      .or(lobby)
      .filter({ visible: true })
      .first()
      .waitFor();
  }
  await p.see(H.gameMenu('chess'));
}
async function pool(p: Player) {
  if (new URL(p.page.url()).pathname === '/') {
    const lobby = p.page.locator('[data-testid^=space-lobby-card-]:visible');
    await lobby.click();
    await p.see(H.gameMenu('chess'));
  }

  await p.hit(H.gameMenu('chess'), H.gameChoiceSettings('multiplayer'));
  await chooseMultiplayerTimeControl(p.ui, '5+0');
  await p.see('multiplayer-find');
}
export async function queue(d: Director, ids: string) {
  await d.step(
    ['pool', 'Matchmaking', ids],
    'Choose five-minute chess',
    'Each host can search for an opponent',
    () => d.together(ids, pool)
  );
  await d.step(
    ['wait', 'Matchmaking', 'A'],
    'Look for an opponent',
    'Alice waits in the pool with the option to stop',
    async () => {
      const a = d.actor('A');
      await match.tapFindOpponent(a.ui);
      await a.see('multiplayer-waiting');
      await a.see('multiplayer-stop');
    }
  );
}
export async function formMatch(d: Director, opponent: string, watch = false) {
  const a = d.actor('A'),
    c = d.actor(opponent);
  const ids = 'A' + opponent + (watch ? 'B' : '');
  await d.step(
    ['match', 'Matchmaking', opponent],
    'Enter the same pool',
    'The two players share one game with opposite colours',
    async () => {
      await match.tapFindOpponent(c.ui);
      await d.together(ids, async (p) => {
        await p.see('multiplayer-game');
        await p.verify('Same ongoing game as Alice', async () => {
          const el = p.loc('multiplayer-game');
          const key = await a
            .loc('multiplayer-game')
            .getAttribute('data-game-id');
          if (!key) throw Error('No game identity');
          await expect(el).toHaveAttribute('data-game-id', key);
          await expect(el).toHaveAttribute('data-outcome', 'ongoing');
          return 'Shared game, ongoing';
        });
      });
      await a.see('multiplayer-colour');
      await c.see('multiplayer-colour');
      await c.verify('Opposite playing colours', async () => {
        const first = await a.loc('multiplayer-colour').innerText(),
          second = await c.loc('multiplayer-colour').innerText();
        expect(first.includes('White')).not.toBe(second.includes('White'));
        return first + ' / ' + second;
      });
      if (watch) {
        await d.actor('B').absent('multiplayer-resign');
        await d.actor('D').absent('multiplayer-game');
        await d.actor('D').see(H.notificationsFilterAll);
      }
    }
  );
  return { a, c, ids };
}
export async function colours(d: Director, opponent: string, watch = false) {
  const { a, c, ids } = await formMatch(d, opponent, watch);
  const white = (await a.loc('multiplayer-colour').innerText()).includes(
    'White'
  )
    ? a
    : c;
  const black = white === a ? c : a;
  return { ids, white, black };
}
export async function pair(d: Director, opponent: string, watch = false) {
  const { ids, white, black } = await colours(d, opponent, watch);
  if (watch) return checkmate(d, ids, white, black);
  await resign(d, opponent, white, black);
}
async function checkmate(
  d: Director,
  ids: string,
  white: Player,
  black: Player
) {
  const a = d.actor('A');
  const line: [Player, number, number, number, number, string][] = [
    [white, 5, 6, 5, 5, 'f3'],
    [black, 3, 6, 3, 4, 'e5'],
    [white, 6, 6, 6, 4, 'g4'],
    [black, 4, 7, 0, 3, 'Qh4'],
  ];
  for (const [i, [p, x, y, u, v, san]] of line.entries()) {
    await d.step(
      ['ply-' + (i + 1), 'Blitz', p.id],
      'Play ' + san + (i === 3 ? ' for checkmate' : ''),
      'All three boards receive ' + san,
      async () => {
        const board = p.ui.get('multiplayer-board');
        await board.tapAt({ xRatio: (x + 0.5) / 8, yRatio: (y + 0.5) / 8 });
        await board.tapAt({ xRatio: (u + 0.5) / 8, yRatio: (v + 0.5) / 8 });
        await d.together(ids, (q) => q.see('multiplayer-move-' + (i + 1), san));
      }
    );
  }
  await d.step(
    ['result', 'Blitz', ids],
    'Review checkmate',
    'Black wins and the spectator sees the same completed game',
    async () => {
      await black.see('multiplayer-announcement', 'You won');
      await white.see('multiplayer-announcement', 'You lost');
      await d.actor('B').see('multiplayer-announcement');
      await d.actor('B').verify('Game ended for the spectator', async () => {
        const board = d.actor('B').loc('multiplayer-game');
        await expect(board).not.toHaveAttribute('data-outcome', 'ongoing');
        return (await board.getAttribute('data-outcome')) ?? 'Board closed';
      });
      await d.actor('D').absent('multiplayer-game');
      await d.actor('D').absent(H.notificationsFriendRequestCard(a.handle));
    }
  );
}
async function resign(
  d: Director,
  opponent: string,
  white: Player,
  black: Player
) {
  const a = d.actor('A'),
    c = d.actor(opponent),
    ids = 'A' + opponent;
  await d.step(
    ['opening', 'Blitz', white.id + black.id],
    'Play e4 and e5',
    'The same moves reach every board',
    async () => {
      await match.PLAY_E4(white.ui);
      await match.PLAY_E5(black.ui);
      await d.together(ids, (p) => p.see('multiplayer-move-2', 'e5'));
    }
  );
  await d.step(
    ['resign-match', 'Blitz', opponent],
    'Request resignation',
    'The player has a choice to keep playing or confirm',
    async () => {
      if (await c.loc('multiplayer-open-commands').isVisible())
        await c.hit('multiplayer-open-commands');
      await c.hit('multiplayer-resign');
      await c.see('multiplayer-confirm');
      await c.see('multiplayer-cancel');
    }
  );
  await d.step(
    ['confirmed', 'Blitz', opponent],
    'Confirm resignation',
    'The game acknowledges the decision',
    async () => {
      await c.hit('multiplayer-confirm');
      await c.see('multiplayer-dismiss');
      await c.absent('multiplayer-confirm-error');
    }
  );
  await d.step(
    ['result', 'Blitz', opponent],
    'Resign the matched game',
    'The winner and loser receive complementary results',
    async () => {
      await c.hit('multiplayer-dismiss');
      await d.together('A' + opponent, (p) =>
        p.see('multiplayer-announcement', p === a ? 'You won' : 'You lost')
      );
    }
  );
}
export async function play(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['host', 'Spaces', 'AC'],
    'Host independent spaces',
    'Alice and Clara each control their own space',
    async () => {
      await d.together('AC', host);
      expect(spaceLinkFromLocation(a.page.url())).not.toBe(
        spaceLinkFromLocation(d.actor('C').page.url())
      );
    }
  );
  await d.step(
    ['join', 'Spaces', 'B'],
    'Join Alice from her link',
    'Basil has guest controls and both see two people',
    async () => {
      await join(b, a);
      await d.together('AB', (p) => presence(p, 2));
    }
  );
  await d.together('AB', (p) => p.hit(H.spaceMembersClose));
  await inSpace(d, a, b);
}
async function inSpace(d: Director, a: Player, b: Player) {
  await table(d);
  await d.step(
    ['return', 'Spaces', 'AB'],
    'Return to game selection',
    'Basil follows Alice to the game menu',
    async () => {
      if (await b.loc('game-result-close').isVisible())
        await b.hit('game-result-close');
      await menu(a);
      await b.see(H.gameMenu('chess'));
    }
  );
  await queue(d, 'AC');
  await d.step(
    ['watch', 'Matchmaking', 'B'],
    'Follow the host’s search',
    'Basil sees the host search and remains a space guest',
    async () => {
      await b.see('multiplayer-waiting', '5+0');
      await b.see(H.spaceLeave);
      await b.absent(H.spaceStop);
    }
  );
  await pair(d, 'C', true);
  await d.step(
    ['close', 'Spaces', 'A'],
    'Stop the shared space',
    'The guest sees the closure. Clara retains her space.',
    async () => {
      await stopActiveSpace(a.ui);
      await b.see(H.spaceStopped);
      await d.actor('C').see(H.spaceStop);
    }
  );
}
