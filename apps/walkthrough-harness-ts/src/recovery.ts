import { pageAppBuildScript } from '@libs/harness-ts/app-build';
import { localDeviceDatabase } from '@libs/harness-ts/stack-database';
import {
  expectGameSessionBotReply,
  expectGameSessionReady,
  playGameSessionE4,
  startGameSessionAgainstBot,
} from '@libs/runtime-harness-ts/game-session-journey';
import { readPublicGameSession } from '@libs/runtime-harness-ts/game-session-party-turn';
import { passThreeHeartsCards } from '@libs/runtime-harness-ts/hearts-trick-journey';
import {
  openGameSetupInSpace,
  openTab,
} from '@libs/runtime-harness-ts/journey-gestures';
import { spaceLinkFromLocation } from '@libs/runtime-harness-ts/journey-types';
import { expectNextPuzzleReady } from '@libs/runtime-harness-ts/puzzle-gestures';
import {
  refuseStepSave,
  reopenAttempt,
} from '@libs/runtime-harness-ts/sokoban-retry';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@libs/runtime-harness-ts/space-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import { counts, starter } from '@libs/walkthrough-harness-ts/content';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { accounts, authenticate } from '@libs/walkthrough-harness-ts/people';
import { host, join, presence } from '@libs/walkthrough-harness-ts/play';
import { hosting } from '@libs/walkthrough-harness-ts/variants';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import { finishSolution } from './puzzles';

async function quiet(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['present', 'Presence', 'B'],
    'Join the host and open People',
    'Two people are present with no idle marker',
    async () => {
      await join(b, a);
      await presence(b, 2);
      await expect(
        b.page.locator('[data-testid^="space-member-idle-"]:visible')
      ).toHaveCount(0);
    }
  );
  const hostRow = b.page
    .locator('[data-testid^="space-member-row-"]:visible')
    .filter({ hasText: /Host/i })
    .first();
  await d.step(
    ['idle', 'Presence', 'A'],
    'Leave the hosting browser untouched for two minutes',
    'The host is marked idle but remains in the two-person space',
    async () => {
      await expect(hostRow).toContainText(/idle/i, { timeout: 160000 });
      await expect(b.loc(H.spacePresenceCount)).toHaveText('2');
      await b.see(H.spaceMembersClose);
      await a.see(H.spaceStop);
    }
  );
  await d.step(
    ['active', 'Presence', 'A'],
    'Open People on the host device',
    'The remote roster marks the host online again',
    async () => {
      await presence(a, 2);
      await expect(hostRow).toContainText(/online/i, { timeout: 25000 });
      await expect(b.loc(H.spacePresenceCount)).toHaveText('2');
      await b.see(H.spaceMembersClose);
    }
  );
}
async function mirrored(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['host', 'Devices', 'A'],
    'Host on the first device',
    'The same space appears in the second lobby',
    async () => {
      await host(a);
      await openTab(b.ui, H.tabSpaces);
      await b.see(lobbyCard(a));
    }
  );
  await d.step(
    ['chess', 'Chess', 'A'],
    'Start a local chess game against the computer',
    'The first device has the move',
    async () => {
      await startBotChess(a);
    }
  );
  await d.step(
    ['reply', 'Chess', 'A'],
    'Play e4 and wait for the reply',
    'The game has two moves and passes control back to White',
    async () => {
      await playGameSessionE4(a.ui);
      await expectGameSessionBotReply(a.ui);
      await a.see('game-session-review-move-2');
    }
  );
  await d.step(
    ['mirror', 'Devices', 'B'],
    'Open this game on the second device',
    'Both positions match and the mirror needs to take control before moving',
    async () => {
      await b.hit(lobbyCard(a));
      await b.see('space-use-this-device');
      await b.see('game-session-review-move-2');
      await samePosition(a, b);
    }
  );
  await d.step(
    ['handoff', 'Devices', 'B'],
    'Request control on the second device',
    'The original device yields control without resetting the turn',
    async () => {
      await b.hit('space-use-this-device');
      await a.see('space-use-this-device');
      await b.absent('space-use-this-device');
      await samePosition(a, b);
    }
  );
}
function lobbyCard(a: Player) {
  const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!id) throw Error('Missing hosted space');
  return H.spaceLobbyCard(id);
}
async function samePosition(a: Player, b: Player) {
  await b.verify('Matching position and turn', async () => {
    const [one, two] = await Promise.all([
      readPublicGameSession(a.ui),
      readPublicGameSession(b.ui),
    ]);
    expect(one.ply).toEqual(2);
    expect(two.ply).toEqual(one.ply);
    expect(two.position).toEqual(one.position);
    expect(two.turn).toEqual(one.turn);
    return 'Two moves, ' + one.turn + ' to play';
  });
}
async function dealHearts(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['deal', 'Hearts', 'A'],
    'Start a four-player private game with three bots',
    'A hand is dealt with a pass control',
    async () => {
      await openGameSetupInSpace(a.ui, 'hearts', 'vs-bot');
      await a.hit('game-session-start');
      await a.see('game-session-board-pass');
    }
  );
  return a;
}
async function hand(d: Director) {
  const a = await dealHearts(d);
  await d.step(
    ['offline', 'Hearts', 'A'],
    'Disconnect before selecting cards',
    'The local table still accepts a pass',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see('game-session-board-pass');
    }
  );
  await d.step(
    ['pass', 'Hearts', 'A'],
    'Pass three cards to the left',
    'All four hands exchange cards and the first trick can begin',
    async () => {
      await passThreeHeartsCards(a.ui);
      await a.absent('game-session-board-pass');
      await a.see('game-session-board-center');
    }
  );
  await d.step(
    ['trick', 'Hearts', 'A'],
    'Play the first legal card',
    'At least one trick is completed while offline and the turn comes back',
    async () => {
      const legal = a.page
        .locator(
          '[data-testid^=game-session-board-card-][aria-disabled=false]:visible'
        )
        .first();
      await legal.press('Enter');
      await a.see('game-session-review-move-4');
      await expect(a.loc('game-session-board-center')).toContainText(
        /Your turn|You took the trick/,
        { timeout: 20000 }
      );
    }
  );
  const state = await readPublicGameSession(a.ui);
  await d.step(
    ['connect', 'Recovery', 'A'],
    'Reconnect the device',
    'The accepted turns and position are preserved',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      const after = await readPublicGameSession(a.ui);
      expect(after.ply).toBeGreaterThanOrEqual(4);
      expect(after.position).toBe(state.position);
    }
  );
}
export const recovery: Plan[] = [
  {
    spec: journey({
      id: 'game-mirror',
      title: 'Take a game to another device',
      description:
        'Control the same chess board from two independent browser sessions, one device at a time.',
      roles: ['First device', 'Second device'],
      features: ['spaces', 'games', 'account', 'chess'],
      routes: [...spaceRoutes, ...socialRoutes],
      states: ['played', 'mirror', 'control transferred'],
      sources: ['games/game-session-devices'],
    }),
    perform: mirrored,
  },
  {
    spec: journey({
      id: 'offline-hand',
      title: 'Play an offline hand of Hearts',
      description:
        'Exchange cards, play a trick against three bots and check the same position on recovery.',
      roles: ['Host'],
      features: ['games', 'hearts', 'recovery'],
      routes: spaceRoutes,
      states: ['dealt', 'offline', 'passed', 'trick', 'reconnected'],
      sources: ['games/multi-seat-recovery'],
    }),
    perform: hand,
  },
  {
    spec: journey({
      id: 'idle-host',
      title: 'An idle host is still present',
      description:
        'Wait for the real inactivity threshold, observe it from another browser and wake the host.',
      roles: ['Host', 'Participant'],
      features: ['spaces', 'social'],
      routes: spaceRoutes,
      states: ['online', 'idle', 'active again'],
      sources: ['spaces/space-idle'],
    }),
    perform: quiet,
  },
];

export async function startBotChess(a: Player) {
  await startGameSessionAgainstBot(a.ui);
  const start = a.loc('game-session-start');
  await start.or(a.loc('game-session-board')).first().waitFor();
  if (await start.isVisible()) await a.hit('game-session-start');
  await expectGameSessionReady(a.ui);
  await a.see('game-session-board');
}

async function firstSolve(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A');
  const b = d.actor('B');
  const companion = 'puzzle-assistant';
  await d.step(
    ['download', 'Progress', 'A'],
    'Start a puzzle in the first browser',
    'The second device shows the same person’s space',
    async () => {
      await host(a);
      await openTab(b.ui, H.tabSpaces);
      await b.see(lobbyCard(a));
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await a.see(H.chessPuzzleBoard);
    }
  );
  const id = await a.loc(companion).getAttribute('data-puzzle');
  if (!id) throw Error('Missing first puzzle');
  await d.step(
    ['solve', 'Progress', 'A'],
    'Solve on the first device',
    'The puzzle has a solved summary',
    async () => {
      await finishSolution(a);
      await a.attribute(companion, 'data-puzzle', id);
    }
  );
  return { a, b, companion, id };
}
async function nextOnSecondDevice(d: Director) {
  const { a, b, companion, id } = await firstSolve(d);
  await d.step(
    ['mirror', 'Devices', 'B'],
    'Open the same space in the second browser',
    'The second browser can take control of the space',
    async () => {
      await b.hit(lobbyCard(a));
      await b.see('space-use-this-device');
      await b.see(H.chessPuzzleBoard);
    }
  );
  await d.step(
    ['handoff', 'Devices', 'B'],
    'Transfer control to the second browser',
    'The solved puzzle transfers to the new device',
    async () => {
      await b.hit('space-use-this-device');
      await a.see('space-use-this-device');
      await b.absent('space-use-this-device');
      await b.attribute(companion, 'data-puzzle', id);
      await b.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
    }
  );
  await d.step(
    ['next', 'Progress', 'B'],
    'Move to the next puzzle',
    'The new puzzle differs from the completed one',
    async () => {
      await expectNextPuzzleReady(b.ui);
      await b.verify('Different puzzle on device B', async () => {
        await expect(b.loc(companion)).toHaveAttribute('data-puzzle', /.+/);
        const next = await b.loc(companion).getAttribute('data-puzzle');
        if (!next || next === id) throw Error('No new puzzle after ' + id);
        return id + ' → ' + next;
      });
      await b.see(H.chessPuzzleActionHint);
    }
  );
}
recovery.push({
  spec: journey({
    id: 'puzzle-handoff',
    title: 'Take the next puzzle to another device',
    description:
      'Solve a puzzle, transfer the space and verify the completed position is skipped when advancing.',
    features: ['games', 'chess', 'puzzles', 'recovery'],
    routes: spaceRoutes,
    roles: ['Solver', 'Second device'],
    states: ['playing', 'solved', 'mirrored', 'takeover', 'new puzzle'],
    sources: ['games/puzzle-selection'],
  }),
  perform: nextOnSecondDevice,
});

async function updateClient(d: Director) {
  await accounts(d);
  const a = d.actor('A');
  await d.step(
    ['away', 'Update', 'A'],
    'Disconnect the signed-in device',
    'The saved username stays on the offline profile',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.profileDisplayUsername, a.handle);
      await a.page.evaluate(pageAppBuildScript('outdated'));
    }
  );
  await d.step(
    ['obsolete', 'Update', 'A'],
    'Reconnect with the previous sync protocol',
    'The live service rejects the old version and the app offers an update within 15 seconds',
    async () => {
      await a.page.context().setOffline(false);
      await a.see(H.appUpdateRequired, 'Update the app');
    }
  );
  await d.step(
    ['update', 'Update', 'A'],
    'Choose Update to reload the current client',
    'The signed-in profile keeps its username and the update request clears',
    async () => {
      await a.page.evaluate(pageAppBuildScript('current'));
      await Promise.all([
        a.page.waitForEvent('domcontentloaded'),
        a.page
          .getByRole('button', { name: 'Update', exact: true })
          .click({ timeout: 7500 }),
      ]);
      await openTab(a.ui, H.tabProfile);
      await a.see(H.profileDisplayUsername, a.handle);
      await a.absent(H.appUpdateRequired);
      await a.absent(H.statusConnectionMissing);
    }
  );
}
recovery.push({
  spec: journey({
    id: 'app-update',
    title: 'Update after time away',
    description:
      'Use the existing version fixture to reconnect with an outdated sync protocol, accept the update and check the saved profile.',
    roles: ['Returning member'],
    features: ['account', 'recovery'],
    routes: ['/profile'],
    states: ['offline', 'update required', 'profile saved'],
    sources: ['runtime/app-updates'],
  }),
  perform: updateClient,
});

async function retryStep(d: Director) {
  const a = await starter(d, 'sokoban');
  const id = await a.loc('content-attempt').getAttribute('data-attemptid');
  if (!id) throw Error('Missing attempt identity');
  await d.step(
    ['refused', 'Warehouse', 'A'],
    'Step right while the local device refuses to save',
    'The previous position stays saved and Retry is available',
    async () => {
      await counts(a, '0');
      await refuseStepSave(
        await localDeviceDatabase(a.page, d.stack.web),
        async () => {
          await a.loc('sokoban-board').press('ArrowRight');
          await a.see(
            'content-position-save-status',
            'Your previous position is still saved on this device.'
          );
          await a.see('content-retry-position');
        }
      );
    }
  );
  await d.step(
    ['retry', 'Warehouse', 'A'],
    'Choose Retry once',
    'The device saves one move with zero pushes',
    async () => {
      await a.hit('content-retry-position');
      await a.see(
        'content-position-save-status',
        'Progress saved on this device.'
      );
      await counts(a, '1');
    }
  );
  await d.step(
    ['reopen', 'Warehouse', 'A'],
    'Leave the puzzle and reopen the same attempt',
    'The saved attempt shows exactly one move and zero pushes',
    async () => {
      await reopenAttempt({ ui: a.ui, timeoutMs: 12000 }, id);
      await a.attribute('content-attempt', 'data-attemptid', id);
      await counts(a, '1');
    }
  );
}
recovery.push({
  spec: journey({
    id: 'retry-step',
    title: 'Save a Sokoban move again',
    description:
      'Use the device write-failure fixture on the first move, retry once and reopen the same puzzle attempt.',
    roles: ['Guest solver'],
    features: ['sokoban', 'recovery', 'puzzles'],
    routes: spaceRoutes,
    states: ['save refused', 'retry', 'position saved', 'reopen'],
    sources: ['runtime/reopen-sokoban-position'],
  }),
  perform: retryStep,
});
