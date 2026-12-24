import { harnessIdpAccountId } from '@product/test-world-harness/idp';
import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import { expect } from '@playwright/test';
import { opening } from './actions/matches';
import { accounts, friends, open } from './actions/people';
import { host } from './actions/play';
import { solve, start, training } from './puzzles';

async function listen(p: Player) {
  const client = await p.page.context().newCDPSession(p.page);
  let count = 0;
  client.on('WebAudio.audioNodeCreated', ({ node }) => {
    if (node.nodeType === 'AudioBufferSource') count++;
  });
  await client.send('WebAudio.enable');
  return {
    mark: () => count,
    heard: (before: number) =>
      p.verify('Chromium creates a new Web Audio buffer source', async () => {
        await expect.poll(() => count).toBeGreaterThan(before);
        return (
          String(count - before) +
          ' buffer source(s) observed. Silent video does not verify audibility.'
        );
      }),
  };
}
const cell = (p: Player, s: string) => p.loc('multiplayer-board-square-' + s);
async function move(
  d: Director,
  player: Player,
  spec: [string, string, string, number],
  listeners: Awaited<ReturnType<typeof listen>>[]
) {
  const [from, to, notation, ply] = spec;
  await d.step(
    ['ply-' + ply, 'Chess', player.id],
    'Play ' + notation + ' by keyboard',
    'Both players see ' +
      notation +
      ' in the move list and receive audio activity',
    async () => {
      await cell(player, from).press('Enter');
      await expect(cell(player, to)).toHaveAccessibleName(/Legal destination/);
      const before = listeners.map((c) => c.mark());
      await cell(player, to).press('Enter');
      await d.together(d.all, async (p) => {
        await p.see('multiplayer-move-' + ply, notation);
      });
      await Promise.all(listeners.map((c, i) => c.heard(before[i] ?? 0)));
    }
  );
}
async function capture(d: Director) {
  const { white, black } = await opening(d);
  const audio = await Promise.all(d.players.map(listen));
  await move(d, white, ['g1', 'f3', 'Nf3', 3], audio);
  await move(d, black, ['g8', 'f6', 'Nf6', 4], audio);
  await d.step(
    ['target', 'Tactics', white.id],
    'Select the knight on f3',
    'The black pawn on e5 is a legal capture for White',
    async () => {
      await cell(white, 'f3').press('Enter');
      await white.attribute(
        'multiplayer-board-square-e5',
        'aria-label',
        'e5, Black pawn, Legal destination'
      );
      await black.attribute(
        'multiplayer-board-square-e5',
        'aria-label',
        'e5, Black pawn'
      );
    }
  );
  await d.step(
    ['take', 'Tactics', white.id],
    'Capture the pawn on e5',
    'Both boards settle on the white knight and remove the pawn',
    async () => {
      await cell(white, 'e5').press('Enter');
      await d.together(d.all, async (p) => {
        await p.see('multiplayer-move-5', 'Nxe5');
        await p.attribute(
          'multiplayer-board-square-e5',
          'aria-label',
          'e5, White knight'
        );
        await p.attribute(
          'multiplayer-board-square-f3',
          'aria-label',
          'f3, empty'
        );
      });
    }
  );
}
async function pressure(d: Director) {
  const { white } = await opening(d, '1+0', undefined, 'rated');
  await d.step(
    ['running', 'Bullet', white.id],
    'Read the two clocks after e4 and e5',
    'Neither clock is low at the start of the turn',
    () =>
      d.together(d.all, async (p) => {
        await p.attribute('multiplayer-white-clock', 'data-low', 'false');
        await p.attribute('multiplayer-black-clock', 'data-low', 'false');
        await p.see('multiplayer-stakes-shown', 'Rated');
      })
  );
  await d.step(
    ['warning', 'Bullet', white.id],
    'Wait until White has ten seconds left',
    'Both players see only White’s clock enter the low-time state',
    () =>
      d.together(d.all, async (p) => {
        const clock = p.loc('multiplayer-white-clock');
        await expect(clock).toHaveAttribute('data-low', 'true', {
          timeout: 65000,
        });
        await p.attribute('multiplayer-black-clock', 'data-low', 'false');
        await p.see('multiplayer-white-clock');
      })
  );
  await d.step(
    ['flag', 'Bullet', white.id],
    'Let the last seconds run out',
    'Both players see Black win on time',
    () =>
      d.together(d.all, async (p) => {
        await expect(
          p.page.getByText(/White ran out of time/i).first()
        ).toBeVisible({ timeout: 20000 });
        await p.see('game-result-close');
        await p.see(
          'multiplayer-announcement',
          p.id === white.id ? 'You lost' : 'You won'
        );
        await p.see(
          'multiplayer-seat-' +
            (p.id === white.id ? 'white' : 'black') +
            '-rating',
          '?'
        );
      })
  );
}
async function effects(d: Director) {
  const a = await start(d);
  const audio = await listen(a);
  const before = audio.mark();
  await solve(d, a);
  await d.step(
    ['source', 'Sound', 'A'],
    'Check the solve feedback',
    'A solved attempt triggers Web Audio in the browser',
    async () => {
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await audio.heard(before);
    }
  );
}
async function ring(d: Director) {
  await accounts(d);
  const a = d.actor('A'),
    b = d.actor('B');
  const audio = await listen(b);
  const before = audio.mark();
  await friends(d);
  await d.step(
    ['inbox', 'Sounds', 'B'],
    'Inspect the new friendship',
    'The receiving device produced audio during the exchange',
    async () => {
      await b.see(H.friendStatusFriends(a.handle));
      await audio.heard(before);
      await Promise.all([
        openTab(a.ui, H.tabSpaces),
        openTab(b.ui, H.tabProfile),
      ]);
      await b.hit(H.profileFriendsStats);
      await b.see(H.friendsListRow(a.handle));
      await expect(
        b.page.locator('[data-testid^=friend-live-space-]:visible')
      ).toHaveCount(0);
    }
  );
  await d.step(
    ['live', 'Presence', 'A'],
    'Host a space for the first time',
    'The friend sees the live space and the browser produces audio',
    async () => {
      const mark = audio.mark();
      await host(a);
      await expect(
        b.page.locator('[data-testid^=friend-live-space-]:visible')
      ).toHaveCount(1, { timeout: 20000 });
      await audio.heard(mark);
    }
  );
}
export const signals: Plan[] = [
  {
    spec: journey({
      id: 'capture-knight',
      title: 'Knight capture with sound feedback',
      description:
        'Play both sides by keyboard. Observe Chromium audio activity, legal highlights and the final capture. Video playback is silent.',
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      features: ['games', 'matchmaking', 'chess'],
      states: ['legal target', 'audio activity', 'capture'],
      sources: [
        'chess-board/board-motion',
        'chess-board/board-sound',
        'games/game-sound',
      ],
    }),
    perform: capture,
  },
  {
    spec: journey({
      id: 'bullet-warning',
      title: 'Ten seconds left',
      description:
        'Observe the running clock and wait for a real one-minute game to end on time.',
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      features: ['games', 'matchmaking'],
      states: ['running', 'low time', 'flag'],
      sources: [
        'games/matched-game-ratings',
        'games/matched-game-low-on-time',
        'games/matched-game-over',
      ],
    }),
    perform: pressure,
  },
  training(
    {
      id: 'solve-sound',
      title: 'Puzzle sound activity',
      description:
        'Measure Web Audio source creation during a solve. The recording itself has no soundtrack.',
      states: ['solved', 'audio activity'],
      sources: ['games/puzzle-sound', 'chess/puzzle-sound'],
    },
    effects
  ),
  {
    spec: journey({
      id: 'friend-sound',
      title: 'A friend goes live',
      description:
        'Monitor browser audio activity during a friendship exchange and on going live. The video is silent.',
      roles: ['Host', 'Listener'],
      routes: [...spaceRoutes, ...socialRoutes],
      features: ['spaces', 'social'],
      states: ['request', 'accepted', 'live', 'audio activity'],
      sources: ['friends/friend-live-sounds', 'runtime/heard-moments'],
    }),
    perform: ring,
  },
];

async function offlineFlag(d: Director) {
  const { white } = await opening(d, '1+0');
  const key = await white.loc('multiplayer-game').getAttribute('data-game-id');
  if (!key) throw Error('No match to resume');
  await d.step(
    ['disconnect', 'Connection', d.all],
    'Disconnect both devices after e4 and e5',
    'Both browsers signal a lost connection on the same game',
    () =>
      d.together(d.all, async (p) => {
        await p.page.context().setOffline(true);
        await p.see(H.statusConnectionMissing);
        await p.attribute('multiplayer-game', 'data-game-id', key);
      })
  );
  const disconnected = d.time();
  await d.step(
    ['elapsed', 'Connection', d.all],
    'Keep both devices offline for the full minute',
    'Both devices remain offline past the original time control',
    async () => {
      await expect
        .poll(() => d.time() - disconnected, {
          intervals: [1000],
          timeout: 70000,
        })
        .toBeGreaterThanOrEqual(60);
      await d.together(d.all, (p) => p.see(H.statusConnectionMissing));
    }
  );
  await d.step(
    ['return', 'Adjudication', d.all],
    'Reconnect and inspect the original match',
    'The same game has a Black win on time for both participants',
    () =>
      d.together(d.all, async (p) => {
        await p.page.context().setOffline(false);
        await p.absent(H.statusConnectionMissing);
        await p.attribute('multiplayer-game', 'data-game-id', key);
        await p.attribute('multiplayer-game', 'data-outcome', 'black');
        await p.see('game-result-close');
        await p.see(
          'multiplayer-announcement',
          p === white ? 'You lost' : 'You won'
        );
        await expect(
          p.page.getByText(/White ran out of time/i).first()
        ).toBeVisible();
      })
  );
}
signals.push({
  spec: journey({
    id: 'offline-flag',
    title: 'Two offline devices and a running clock',
    description:
      'Match at 1+0, play the opening and keep both browsers offline for a minute. Resume the same result on each device.',
    roles: ['Player', 'Opponent'],
    routes: spaceRoutes,
    features: ['games', 'chess', 'matchmaking', 'recovery'],
    states: ['paired', 'playing', 'offline', 'reconnected', 'timeout'],
    sources: [
      'games/matched-game-interruption',
      'matchmaking/lasting-outcomes',
    ],
  }),
  perform: offlineFlag,
});

async function outage(d: Director, p: Player, down: boolean) {
  const origin = p.id === 'A' ? d.stack.idp.google : d.stack.idp.apple;
  const response = await p.page.request.put(origin + '/__admin/behavior', {
    data: {
      session: { reuseLastAccount: false },
      probabilities: { tokenUnavailable: down ? 1 : 0 },
    },
    maxRedirects: 0,
  });
  expect(response.ok(), 'Configure the local provider').toBe(true);
}
async function accountChoice(p: Player, retry = false) {
  await p.hit(p.id === 'A' ? H.authMethodGoogle : H.authMethodApple);
  const account = p.loc('oauth-mock-account-' + harnessIdpAccountId(p.email));
  const consent = p.loc('oauth-mock-allow');
  const done = p.loc(H.authSignedInDone);
  await account.or(consent).or(done).first().waitFor();
  if (await account.isVisible()) await account.click();
  if (retry) {
    await consent.or(done).first().waitFor();
    if (await consent.isVisible()) await p.hit('oauth-mock-allow');
    await p.see(H.authSignedInDone);
    return;
  }
  await p.see('oauth-mock-allow');
}
async function consentDuringOutage(d: Director) {
  await open(d);
  await d.step(
    ['options', 'Accounts', d.all],
    'Inspect the sign-in methods before choosing a provider',
    'Both browsers offer Google and Apple without an email link on this stack',
    () =>
      d.together(d.all, async (p) => {
        await openSignInOptions(p.ui);
        await p.see(H.authMethodGoogle);
        await p.see(H.authMethodApple);
        await p.absent(H.authMethodEmail);
      })
  );
  await d.step(
    ['consent', 'Accounts', d.all],
    'Choose Google on the first device and Apple on the second',
    'Both test providers present consent',
    () =>
      d.together(d.all, async (p) => {
        await outage(d, p, true);
        await accountChoice(p);
      })
  );
}
async function providerRecovery(d: Director) {
  await consentDuringOutage(d);
  await d.step(
    ['unavailable', 'Accounts', d.all],
    'Allow access during the simulated provider outage',
    'Both guests get a clear failure and can retry',
    () =>
      d.together(d.all, async (p) => {
        await p.hit('oauth-mock-allow');
        await p.see(H.authSignInFailed, 'Sign-in failed');
        await p.see(H.authSignInFailed, 'Try again');
        await p.absent(H.authSignedInDone);
        await p.absent(H.accountSignOut);
      })
  );
  await d.step(
    ['retry', 'Recovery', d.all],
    'Restore the two local providers and retry',
    'Each browser can choose its provider again',
    () =>
      d.together(d.all, async (p) => {
        await outage(d, p, false);
        await p
          .loc(H.authSignInFailed)
          .getByText('Try again', { exact: true })
          .click();
        await p.see(H.authMethodGoogle);
        await p.see(H.authMethodApple);
      })
  );
  await d.step(
    ['recovered', 'Recovery', d.all],
    'Sign in with the same accounts',
    'Each browser is signed in independently after service returns',
    () =>
      d.together(d.all, async (p) => {
        await accountChoice(p, true);
        await p.hit(H.authSignedInDone);
        await p.see(H.accountSignOut);
        await p.see(
          H.accountSignInMethod(p.id === 'A' ? 'google' : 'apple'),
          p.email
        );
      })
  );
}
signals.push({
  spec: journey({
    id: 'provider-recovery',
    title: 'Retry when sign-in fails',
    description:
      'Experience a local sign-in provider outage on two devices, restore the providers and retry.',
    roles: ['Google guest', 'Apple guest'],
    routes: ['/more/account', '/sso-callback'],
    features: ['account', 'auth', 'recovery'],
    states: [
      'consent',
      'provider unavailable',
      'signed out',
      'retry',
      'signed in',
    ],
    sources: ['auth/provider-trouble'],
  }),
  perform: providerRecovery,
});
