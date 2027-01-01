import { expect } from '@playwright/test';
import * as session from '@product/app-shell-harness/game-session-journey';
import {
  hostSpace,
  openTab,
  stopActiveSpace,
} from '@product/app-shell-harness/journey-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import * as match from '@product/app-shell-harness/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Player } from '@product/walkthrough-harness/director';
import { seeSessionMove } from './board-moves';
import { checkmate } from './chess-line';
import {
  playOpening,
  seeMatchResult,
  seeSearchClock,
  seeWatchedSearch,
} from './match-board';
export async function host(p: Player, target?: 'second-device') {
  await hostSpace(p.ui);
  await p.see(H.gameMenu('chess'));
  await p.see(H.spaceStop);
  if (target === 'second-device') await prepareForSecondDevice(p);
}
async function prepareForSecondDevice(owner: Player) {
  await owner.hit(H.spaceMembersButton, H.spaceInviteFriends);
  await owner.see(H.spaceCopyLink, 'Prepare link');
  await owner.hit(H.spaceCopyLink);
  const ready = owner.page.getByText('Link ready', { exact: true });
  await expect(ready).toBeVisible({ timeout: 15000 });
  await owner.hit(H.spaceShareClose, H.spaceMembersClose);
}
export async function join(p: Player, owner: Player) {
  await p.goto(spaceLinkFromLocation(await owner.takeAddress()));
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
export async function table(
  d: Director,
  continuation = playTable,
  watcher?: Player
) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['invite', 'Table game', 'A'],
    'Offer the black pieces to Basil',
    'The invitation names the creator and appears on the second device',
    async () => {
      await session.inviteToBlack(a.ui, (id) =>
        a.loc(id).filter({ hasText: b.handle }).click()
      );
      await session.expectInvitationToBlack(await session.readWhiteName(a.ui))(
        b.ui
      );
      await b.see('game-session-black-accept');
      if (watcher) {
        await watcher.see('game-session-black-invited');
        await watcher.absent('game-session-black-accept');
        await watcher.absent('game-session-black-invitation');
      }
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
      await session.expectStartable(a.ui);
      await b.absent('game-session-start');
    }
  );
  await continuation(d, a, b);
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
      await seeSessionMove(b, 1, 'e4');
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
async function menu(p: Player) {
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
async function pool(p: Player, clock: string, stakes?: 'rated') {
  if (new URL(p.page.url()).pathname === '/') {
    const lobby = p.page.locator('[data-testid^=space-lobby-card-]:visible');
    await lobby.click();
    await p.see(H.gameMenu('chess'));
  }

  await p.hit(H.gameMenu('chess'), H.gameChoice('multiplayer'));
  await chooseMultiplayerTimeControl(p.ui, clock);
  if (stakes) await p.hit('multiplayer-stakes-' + stakes);
  await p.see('multiplayer-find');
}
export async function queue(
  d: Director,
  ids: string,
  clock = '5+0',
  stakes?: 'rated'
) {
  await d.step(
    ['pool', 'Matchmaking', ids],
    clock === '1d' ? 'Choose one day per move' : 'Choose ' + clock + ' chess',
    'Each host can search for an opponent',
    () => d.together(ids, (p) => pool(p, clock, stakes))
  );
  await d.step(
    ['wait', 'Matchmaking', 'A'],
    'Look for an opponent',
    'Alice waits in the pool with the option to stop',
    async () => {
      const a = d.actor('A');
      await match.tapFindOpponent(a.ui);
      await a.see('multiplayer-waiting');
      await a.see(H.navBack);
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
      const key = await a.loc('multiplayer-game').getAttribute('data-game-id');
      if (!key) throw Error('No game identity');
      await d.together(ids, async (p) => {
        await p.see('multiplayer-game');
        await p.attribute('multiplayer-game', 'data-game-id', key);
        await p.attribute('multiplayer-game', 'data-outcome', 'ongoing');
      });
      await a.see('multiplayer-colour');
      await c.see('multiplayer-colour');
      await c.verify('Opposite playing colours', async () => {
        const first = await a.loc('multiplayer-colour').innerText(),
          second = await c.loc('multiplayer-colour').innerText();
        expect(first).toMatch(/\b(White|Black)\b/);
        expect(second).toContain(first.includes('White') ? 'Black' : 'White');
        return first + ' / ' + second;
      });
      if (watch) {
        await d.actor('B').absent('multiplayer-resign');
        await d
          .actor('B')
          .attribute('multiplayer-game', 'data-can-move', 'false');
        await d.actor('B').absent('multiplayer-watching-search');
        await d.actor('D').absent('multiplayer-game');
        await d.actor('D').see(H.notificationsFilterAll);
      }
    }
  );
  const white = (await a.loc('multiplayer-colour').innerText()).includes(
    'White'
  )
    ? a
    : c;
  const black = white === a ? c : a;
  return { ids, white, black };
}
export async function pair(d: Director, opponent: string, watch = false) {
  const { ids, white, black } = await formMatch(d, opponent, watch);
  if (watch) return checkmate(d, ids, white, black);
  await resign(d, opponent, white, black);
}
async function resign(
  d: Director,
  opponent: string,
  white: Player,
  black: Player
) {
  const a = d.actor('A'),
    c = d.actor(opponent);
  await d.step(
    ['opening', 'Blitz', white.id + black.id],
    'Play e4 and e5',
    'The same moves reach every board',
    () => playOpening(a, c)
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
        seeMatchResult(p, p === a ? 'You won' : 'You lost')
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
      await seeSearchClock(a, '5+0');
      await seeWatchedSearch(b);
      await b.absent('multiplayer-waiting');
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
      await d.together('AB', async (p) => {
        await p.see(H.spaceStopped);
        await p.absent('multiplayer-game');
      });
      await d.actor('C').see(H.spaceStop);
      await d
        .actor('C')
        .attribute('multiplayer-game', 'data-reason', 'checkmate');
      await d.actor('D').see(H.notificationsFilterAll);
    }
  );
}

export async function sharedSearch(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['spaces', 'Devices', 'AC'],
    'Host one space for each account',
    'The second device has access to Alice’s existing space',
    async () => {
      await d.together('AC', host);
      await prepareForSecondDevice(a);
      await openTab(b.ui, H.tabSpaces);
      const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
      if (!id) throw Error('Missing space identifier');
      await b.see(H.spaceLobbyCard(id));
    }
  );
  await queue(d, 'AC');
  await d.step(
    ['mirror', 'Devices', 'B'],
    'Open Alice’s space on her second device',
    'Both devices show a pending five-minute search without starting a second one',
    async () => {
      const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
      if (!id) throw Error('Missing active space');
      await b.hit(H.spaceLobbyCard(id));
      await b.see('space-use-this-device');
      await d.together('AB', (p) => seeSearchClock(p, '5+0'));
      await d.actor('C').see('multiplayer-find');
    }
  );
  await formMatch(d, 'C');
  const game = await a.loc('multiplayer-game').getAttribute('data-game-id');
  if (!game) throw Error('No matched game');
  const same = () =>
    d.together(d.all, async (p) => {
      await p.see('multiplayer-game');
      await p.attribute('multiplayer-game', 'data-game-id', game);
      await p.absent('multiplayer-waiting');
    });
  await d.step(
    ['linked', 'Devices', d.all],
    'Compare all three boards',
    'There is exactly one game across both devices and the opposing account',
    same
  );
  await d.step(
    ['takeover', 'Devices', 'B'],
    'Continue on Alice’s second device',
    'Control moves to B without changing the game or the opponent',
    async () => {
      await b.hit('space-use-this-device');
      await a.see('space-use-this-device');
      await b.absent('space-use-this-device');
      await same();
    }
  );
}

export async function profileResults(
  d: Director,
  result: 'aborted' | 'resigned' | 'casual'
) {
  const empty = result === 'aborted';
  const ranked = result === 'resigned';
  await d.step(
    ['activity', 'Profile', d.all],
    'Compare both match histories',
    empty
      ? 'Neither person has a finished match'
      : 'One win for Alice and one loss for Basil',
    () =>
      d.together(d.all, async (p) => {
        if (await p.loc('game-result-close').isVisible())
          await p.hit('game-result-close');
        await p.hit(H.spaceClose, H.tabProfile, 'profile-tabs-matches');
        if (empty)
          await p.see('profile-match-activity-empty', 'No matches yet');
        else {
          await p.see('profile-matches-finished', '1');
          await p.see('profile-matches-won', p.id === 'A' ? '1' : '0');
          await p.see('profile-matches-drawn', '0');
          await p.see(
            'profile-match-activity-feed',
            p.id === 'A' ? 'Won' : 'Lost'
          );
        }
        const feed = empty ? 'empty' : 'feed';
        await p.reveal('profile-match-activity-' + feed);
      })
  );
  await d.step(
    ['standings', 'Profile', d.all],
    'Check the leaderboard',
    ranked
      ? 'Both profiles rank Alice first and Basil second'
      : 'There are no ranked players',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('profile-tabs-stats');
        const ranking = p.loc('profile-match-leaderboard');
        if (!ranked)
          await p.see('profile-leaderboard-empty', 'Finish a rated game');
        else
          await p.verify('Two places with complementary results', async () => {
            const rows = ranking.locator('[data-testid^=profile-standing-]');
            await expect(rows).toHaveCount(2);
            await expect(rows).toContainText([/#1.*1 win/s, /#2.*0 wins/s]);
            await expect(rows.nth(p.id === 'A' ? 0 : 1)).toContainText('You');
            return (await rows.allInnerTexts()).join(' / ');
          });
        await p.absent('profile-leaderboard-game');
        await p.reveal('profile-match-leaderboard');
      })
  );
}
