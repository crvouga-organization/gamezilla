import { expect } from '@playwright/test';
import { readPublicGameSession } from '@product/app-shell-harness/game-session-party-turn';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { accounts } from './actions/people';
import { hosting } from './actions/variants';

async function invitation(host: Player) {
  await host.page.bringToFront();
  await host.page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(host.page.url()).origin,
    });
  await host.hit('tournament-share');
  await host.see(H.spaceCopyLink);
  await host.hit(H.spaceCopyLink);
  const expected = spaceLinkFromLocation(host.page.url());
  let path = '';
  await host.verify('The invitation opens the host’s space', async () => {
    await expect
      .poll(async () => {
        const copied = await host.page.evaluate(() =>
          navigator.clipboard.readText()
        );
        path = copied ? new URL(copied).pathname : '';
        return path;
      })
      .toBe(expected);
    return 'Copied the current space link';
  });
  await host.hit(H.spaceShareClose);
  return path;
}

async function register(d: Director) {
  const a = d.actor('A');
  const b = d.actor('B');
  await hosting(d, 'A', accounts);
  await d.step(
    ['register', 'Tournament registration', 'A'],
    'Open a Connect Four round robin',
    'Alice has the first seat and needs another player to start',
    async () => {
      await a.hit(
        H.gameMenu('connect-four'),
        H.gameChoice('tournaments'),
        'tournament-create'
      );
      await a.see('tournament-registration', '1/6 players');
      await expect(a.loc('tournament-start')).toBeDisabled();
    }
  );
  await d.step(
    ['invite', 'Tournament registration', d.all],
    'Copy the invitation and follow it on Basil’s device',
    'Basil can join without gaining the host’s controls',
    async () => {
      await b.goto(await invitation(a));
      await joinFromLink(b.ui);
      await b.see('tournament-join');
      await b.absent('tournament-start');
      await b.hit('tournament-join');
      await b.see('tournament-leave');
      await a.see('tournament-registration', '2/6 players');
    }
  );
  await d.step(
    ['pair', 'Connect Four', d.all],
    'Start the tournament and accept the assigned seats',
    'Both players see the same empty board',
    async () => {
      await a.hit('tournament-start', 'tournament-pairing');
      await b.hit('game-session-black-accept');
      for (const player of [b, a]) {
        const ready = player.loc('game-session-ready');
        if (await ready.getByText("I'm ready", { exact: true }).isVisible())
          await ready.click();
      }
      await a.hit('game-session-start');
      await d.together(d.all, (p) => p.see('game-session-board'));
    }
  );
}

async function play(d: Director) {
  for (let ply = 1; ply <= 7; ply++) {
    const player = d.actor(ply % 2 ? 'A' : 'B');
    const column = ply % 2 ? 1 : 2;
    await d.step(
      [`drop-${ply}`, 'Connect Four', player.id],
      `Drop a disc into column ${column}`,
      ply === 7
        ? 'Alice connects four and both players can open the standings'
        : `Both boards show move ${ply}`,
      async () => {
        const slot = player.loc(`game-session-board-column-${column}`);
        await expect(slot).toBeEnabled();
        await slot.press('Enter');
        await d.together(d.all, async (p) => {
          if (ply === 7) return p.see('game-session-standings');
          await p.verify(`Move ${ply} recorded`, async () => {
            await expect
              .poll(async () => (await readPublicGameSession(p.ui)).ply)
              .toBe(ply);
            return `Move ${ply}`;
          });
        });
      }
    );
  }
}

async function checkLeader(p: Player, winner: string) {
  await p.verify(
    'A single win earns first place and three points',
    async () => {
      const first = p.loc('tournament-standing').first();
      await expect(first).toContainText(`#1 · ${winner}`);
      await expect(first).toContainText('1 game');
      await expect(first).toContainText('3 points');
      return first.innerText();
    }
  );
  await p.see('tournament-fixture', `Won by ${winner}`);
}

async function archive(d: Director) {
  const a = d.actor('A');
  const b = d.actor('B');
  await d.step(
    ['standings', 'Tournament standings', d.all],
    'Open the standings from both results',
    'The same single game counts on both devices',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('game-session-standings');
        await checkLeader(p, a.handle);
      })
  );
  await d.step(
    ['archive', 'Past tournaments', d.all],
    'Archive the tournament and reopen it as Basil',
    'The archived table still credits the win to Alice',
    async () => {
      await a.see('tournament-close', 'Archive tournament');
      await a.hit('tournament-close', 'tournament-confirm');
      await b.hit('tournament-archive');
      await checkLeader(b, a.handle);
    }
  );
  await d.step(
    ['replay', 'Tournament replay', 'B'],
    'Rewind the game, return to the winning move and go back',
    'All seven moves are accessible and Back restores the final standings',
    async () => {
      await b.hit('tournament-fixture');
      await b.see('game-history-review-move', 'Move 7 of 7');
      if (await b.loc('companion-review-report').isVisible())
        await b.page.keyboard.press('Escape');
      await b.hit('game-history-review-first');
      await b.see('game-history-review-move', 'Start');
      await b.hit('game-history-review-last');
      await b.see('game-history-review-move', 'Move 7 of 7');
      await b.hit(H.navBack);
      await checkLeader(b, a.handle);
    }
  );
}

export const tournament: Plan = {
  spec: journey({
    id: 'tournament',
    title: 'A round robin with a friend',
    description:
      'Two players join by invitation, play Connect Four to a win and replay the game from the archived standings.',
    roles: ['Host and winner', 'Invited player'],
    features: ['games', 'connect-four', 'tournaments', 'history'],
    states: [
      'registration',
      'pairing',
      'playing',
      'standings',
      'archive',
      'replay',
    ],
    routes: spaceRoutes,
    sources: ['play/tournament-history'],
  }),
  async perform(d) {
    await register(d);
    await play(d);
    await archive(d);
  },
};
