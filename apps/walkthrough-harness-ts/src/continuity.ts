import {
  openTab,
  stopActiveSpace,
} from '@libs/runtime-harness-ts/journey-gestures';
import { expectNextPuzzleReady } from '@libs/runtime-harness-ts/puzzle-gestures';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@libs/runtime-harness-ts/space-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import {
  accounts,
  authenticate,
  friends,
} from '@libs/walkthrough-harness-ts/people';
import { host, join } from '@libs/walkthrough-harness-ts/play';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import { finishSolution } from './puzzles';
import { startBotChess } from './recovery';

async function list(a: Player, b: Player) {
  await openTab(a.ui, H.tabProfile);
  await a.hit(H.profileFriendsStats);
  await a.see(H.friendsListRow(b.handle));
}
async function away(d: Director) {
  await accounts(d);
  await friends(d);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['list', 'Friends', 'A'],
    'Open the established friendship',
    'Alice has Basil on her friends list and Basil sees Alice as a friend',
    async () => {
      await list(a, b);
      await list(b, a);
      await b.hit(H.friendsListRow(a.handle));
      await b.see(H.friendStatusFriends(a.handle));
    }
  );
  await d.step(
    ['away', 'Connection', 'A'],
    'Take Alice offline',
    'Her list remains available while Basil stays connected',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.friendsListRow(b.handle));
      await b.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['remove', 'Friends', 'B'],
    'Remove Alice on Basil’s device',
    'Basil confirms removal while Alice still sees her last known list',
    async () => {
      await b.page.getByRole('button', { name: 'More', exact: true }).click();
      await b.hit(H.friendRemove(a.handle), H.friendRemoveConfirm(a.handle));
      await b.see(H.friendRemoveSuccess(a.handle));
      await a.see(H.friendsListRow(b.handle));
    }
  );
  await d.step(
    ['sync', 'Recovery', 'A'],
    'Reconnect the original device',
    'Alice’s cached friendship clears and both people can start again',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.absent(H.friendsListRow(b.handle));
      await a.see(H.friendsEmpty);
      await b.see(H.friendAdd(a.handle));
    }
  );
}
async function dataReview(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['data', 'Privacy', 'A'],
    'Open personal data controls',
    'The signed-in owner can request a copy and review deletion',
    async () => {
      await a.goto('/profile/privacy');
      await a.see('privacy-export-request');
      await a.see('privacy-delete-review');
    }
  );
  return a;
}
export async function deletion(d: Director) {
  const a = await dataReview(d);
  await d.step(
    ['decision', 'Privacy', 'A'],
    'Review consequences for the temporary test account',
    'A separate confirmation is required before deletion',
    async () => {
      await a.hit('privacy-delete-review');
      await a.see('privacy-delete-modal');
      await a.see('privacy-delete-confirm');
    }
  );
  await d.step(
    ['receipt', 'Privacy', 'A'],
    'Confirm deletion of the isolated walkthrough identity',
    'The privacy screen presents the deletion receipt',
    async () => {
      expect(new URL(a.page.url()).origin).toBe(d.stack.web);
      await a.hit('privacy-delete-confirm');
      await a.see('privacy-deletion-outcome');
      await a.absent('privacy-delete-confirm');
    }
  );
}
async function solveTwo(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['first', 'Progress', 'A'],
    'Solve the first puzzle using hints',
    'Alice has a solved result on the first device',
    async () => {
      await host(a);
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await finishSolution(a);
    }
  );
  await d.step(
    ['second', 'Progress', 'A'],
    'Complete a second puzzle',
    'The summary shows another solved puzzle',
    async () => {
      await expectNextPuzzleReady(a.ui);
      await finishSolution(a);
    }
  );
  await d.step(
    ['retire', 'Progress', 'A'],
    'Stop the first space',
    'The person can move to the second device',
    async () => {
      await stopActiveSpace(a.ui);
      await a.see(H.spaceStopped);
    }
  );
}
async function deletedProgress(d: Director) {
  await authenticate(d, false, true);
  await solveTwo(d);
  const b = d.actor('B');
  await d.step(
    ['stats', 'Progress', 'B'],
    'Open the same solver’s statistics on the other device',
    'Both solves are present on the other device',
    async () => {
      await host(b);
      await b.hit(
        H.gameMenu('chess'),
        H.gameChoice('history'),
        H.gameChoice('stats')
      );
      await b.see(H.chessStatsElo, '?');
      await b.see(H.chessStatsSolved, '2');
      await b.hit('chess-stats-open-log');
      await b.see('chess-stats-log', 'Solved');
    }
  );
  await deletion(d);
  await d.step(
    ['removed', 'Progress', 'B'],
    'Inspect the open log after account deletion',
    'The log and rating disappear without refreshing the device',
    async () => {
      await expect(b.loc('chess-stats-log')).toBeHidden({ timeout: 30000 });
      await b.absent(H.chessStatsElo);
      await b.absent(H.chessStatsSolved);
      await b.absent('chess-stats-open-log');
    }
  );
}
async function deletedFriend(d: Director) {
  await accounts(d);
  await friends(d);
  const b = d.actor('B'),
    a = d.actor('A');
  await d.step(
    ['before', 'Friends', 'B'],
    'Open Basil’s list',
    'Alice appears as an accepted friend',
    () => list(b, a)
  );
  await deletion(d);
  await d.step(
    ['withdrawn', 'Friends', 'B'],
    'Return to the list on the friend’s device',
    'The deleted identity no longer appears',
    async () => {
      await b.page.reload();
      await b.see(H.friendsEmpty);
      await b.absent(H.friendsListRow(a.handle));
    }
  );
}
async function deletedHost(d: Director, playing = false) {
  await accounts(d);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['shared', 'Spaces', 'AB'],
    'Alice hosts and Basil joins',
    'Basil participates while Alice holds the host controls',
    async () => {
      await host(a);
      await join(b, a);
      await a.see(H.spaceStop);
      await b.see(H.spaceLeave);
    }
  );
  if (playing)
    await d.step(
      ['game', 'Chess', 'A'],
      'Start a game against a bot',
      'Both devices display the ongoing game before deletion',
      async () => {
        await startBotChess(a);
        await b.see('game-session-board');
      }
    );
  await deletion(d);
  await d.step(
    ['stopped', 'Spaces', 'B'],
    'Inspect the guest’s space',
    'The space closes for the guest when its owner is withdrawn',
    async () => {
      await b.see(H.spaceStopped);
      await b.absent(H.spaceLeave);
      if (playing) await b.absent('game-session-board');
    }
  );
}
async function exportData(d: Director) {
  await authenticate(d);
  const a = await dataReview(d);
  await d.step(
    ['prepare', 'Export', 'A'],
    'Request a copy from the local data service',
    'The request is acknowledged or the copy is ready',
    async () => {
      await a.hit('privacy-export-request');
      await a.verify('Export progress', async () => {
        const phase = a
          .loc('privacy-export-preparing')
          .or(a.loc('privacy-export-ready'))
          .first();
        await expect(phase).toBeVisible({ timeout: 20000 });
        return await phase.innerText();
      });
    }
  );
  await d.step(
    ['ready', 'Export', 'A'],
    'Wait for preparation',
    'An export summary and retrieval details appear for the owner',
    async () => {
      await expect(a.loc('privacy-export-ready')).toBeVisible({
        timeout: 45000,
      });
      await a.see('privacy-export-summary');
      await a.see('privacy-export-detail');
    }
  );
}
export const continuity: Plan[] = [
  {
    spec: journey({
      id: 'friend-away',
      title: 'A friendship ends while offline',
      description:
        'Compare an offline list with a friend’s removal and watch the list refresh.',
      features: ['friends', 'recovery'],
      states: ['friends', 'offline', 'removed', 'empty'],
      roles: ['Returning friend', 'Connected friend'],
      routes: socialRoutes,
      sources: [
        'friends/relationships-after-time-away',
        'runtime/social-return',
        'runtime/connection-continuity',
      ],
    }),
    perform: away,
  },
  {
    spec: journey({
      id: 'friend-deletion',
      title: 'When a friend deletes their account',
      description:
        'Observe a local account withdrawal from both sides of an established friendship.',
      features: ['friends', 'profile'],
      states: ['established', 'decision', 'receipt', 'empty'],
      roles: ['Account owner', 'Friend'],
      routes: [...socialRoutes, '/profile/privacy'],
      sources: [
        'friends/deleted-account-friendships',
        'profile/account-deletion',
        'profile/personal-data-retention',
      ],
    }),
    perform: deletedFriend,
  },
  {
    spec: journey({
      id: 'withdraw-progress',
      title: 'Withdraw a solver on two devices',
      description:
        'Keep the puzzle log open on a second device while deleting the local test account.',
      features: ['profile', 'spaces', 'games', 'chess'],
      states: ['solved', 'progress', 'history', 'deletion', 'withdrawn'],
      roles: ['Solver', 'Second device'],
      routes: [...spaceRoutes, '/profile/privacy'],
      sources: ['profile/account-deletion'],
    }),
    perform: deletedProgress,
  },
  {
    spec: journey({
      id: 'game-withdrawal',
      title: 'Withdraw the host during a chess game',
      description:
        'Check the view of a guest watching the host play a bot when the host deletes their local account.',
      features: ['profile', 'spaces', 'games'],
      states: ['hosted', 'joined', 'playing', 'receipt', 'stopped'],
      roles: ['Host', 'Guest'],
      routes: [...spaceRoutes, '/profile/privacy'],
      sources: ['spaces/deleted-account-spaces'],
    }),
    perform: (d) => deletedHost(d, true),
  },
  {
    spec: journey({
      id: 'host-deletion',
      title: 'Close a space by deleting its owner',
      description:
        'Observe the guest when the host withdraws their disposable local account.',
      features: ['profile', 'spaces'],
      states: ['hosted', 'joined', 'receipt', 'stopped'],
      roles: ['Host', 'Guest'],
      routes: [...spaceRoutes, '/profile/privacy'],
      sources: [
        'profile/account-deletion',
        'profile/personal-data-retention',
        'spaces/deleted-account-spaces',
      ],
    }),
    perform: deletedHost,
  },
  {
    spec: journey({
      id: 'data-copy',
      title: 'Prepare a personal data copy',
      description:
        'Request a local account export and inspect its status without downloading private data.',
      features: ['profile', 'privacy'],
      states: ['request', 'preparing', 'ready'],
      roles: ['Account owner'],
      routes: ['/more/account', '/profile/privacy'],
      sources: ['profile/personal-data-export'],
    }),
    perform: exportData,
  },
];

async function offlineRestart(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A');
  const b = d.actor('B');
  await d.step(
    ['download', 'Puzzles', 'A'],
    'Open a puzzle on the first device',
    'A signed-in solver has a playable board',
    async () => {
      await host(a);
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await a.see(H.chessPuzzleBoard);
    }
  );
  const identity = await a.loc('puzzle-assistant').getAttribute('data-puzzle');
  if (!identity) throw Error('The downloaded puzzle needs an identifier');
  await d.step(
    ['finish', 'Offline', 'A'],
    'Disconnect and solve the downloaded puzzle',
    'The offline solver sees a solved result',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await finishSolution(a);
    }
  );
  await d.step(
    ['restart', 'Offline', 'A'],
    'Reload without a connection',
    'The same puzzle remains solved on the offline device',
    async () => {
      await a.page.reload();
      await a.see(H.statusConnectionMissing);
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await a.attribute('puzzle-assistant', 'data-puzzle', identity);
    }
  );
  await d.step(
    ['count', 'Offline', 'A'],
    'Open statistics before reconnecting',
    'The offline attempt counted once',
    async () => {
      await a.hit(H.navBack);
      const setup = a.loc(H.chessPuzzleSetup);
      await setup
        .or(a.loc(H.gameChoice('history')))
        .first()
        .waitFor();
      if (await setup.isVisible()) await a.hit(H.navBack);
      await a.hit(H.gameChoice('history'), H.gameChoice('stats'));
      await once(a);
    }
  );
  await repeatedSync(d, a, b);
}
async function once(a: Player) {
  for (const id of [H.chessStatsSolved, H.chessStatsPlayed]) {
    await a.verify(id + ' is exactly one', async () => {
      await expect(a.loc(id)).toHaveText('1', { timeout: 20000 });
      return '1';
    });
  }
}
async function repeatedSync(d: Director, a: Player, b: Player) {
  await d.step(
    ['sync', 'Recovery', 'AB'],
    'Reconnect and inspect the other device',
    'The second browser sees exactly one solve',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await once(a);
      await stopActiveSpace(a.ui);
      await a.see(H.spaceStopped);
      await host(b);
      await b.hit(
        H.gameMenu('chess'),
        H.gameChoice('history'),
        H.gameChoice('stats')
      );
      await once(b);
    }
  );
  await d.step(
    ['repeat', 'Recovery', 'A'],
    'Disconnect and reconnect the original browser again',
    'The second connection restores without a duplicate attempt on the other device',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await b.page.reload();
      await once(b);
    }
  );
}
continuity.push({
  spec: journey({
    id: 'offline-restart',
    title: 'Keep one solve through a restart',
    description:
      'Solve while offline, restart on the same puzzle and reconnect twice. Check the count in another browser.',
    roles: ['Offline solver', 'Second device'],
    features: ['games', 'chess', 'puzzles', 'recovery'],
    routes: spaceRoutes,
    states: [
      'downloaded',
      'offline',
      'solved',
      'restart',
      'reconnected',
      'counted once',
    ],
    sources: ['games/puzzle-offline-days'],
  }),
  perform: offlineRestart,
});
