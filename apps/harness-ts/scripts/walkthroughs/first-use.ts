// @io-wall-ok platform clock

import { chooseGlobalMenuItem } from '@libs/harness-ts/driver-gestures';
import { openTab } from '@libs/runtime-harness-ts/journey-gestures';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { journey, spaceRoutes } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import { open } from './actions/people';
import { hosting } from './actions/variants';
import { checkout } from './membership';

async function profile(p: Player) {
  await openTab(p.ui, H.tabProfile);
  await p.see(H.profileDisplayUsername);
  await expect(p.loc(H.profileDisplayUsername)).toHaveText(/^@\S+/);
  return (await p.loc(H.profileDisplayUsername).innerText()).trim();
}
async function avatar(p: Player) {
  await p.see('profile-change-avatar');
  await p.verify('The profile image is loaded', async () => {
    const img = p.loc('profile-change-avatar').locator('img');
    await expect
      .poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    return 'Loaded avatar';
  });
}
async function defaults(d: Director) {
  await open(d);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['defaults', 'First visit', 'AB'],
    'Compare the profiles on two fresh devices',
    'Each guest starts with a different public username and an avatar',
    async () => {
      const [left, right] = await Promise.all([profile(a), profile(b)]);
      await a.verify('Distinct guest usernames', async () => {
        expect(left).not.toEqual(right);
        return [left, right].join(' and ');
      });
      await d.together('AB', avatar);
    }
  );
}
async function offline(d: Director) {
  await open(d);
  const a = d.actor('A'),
    ctx = a.page.context();
  await d.step(
    ['ready', 'Connected', 'A'],
    'Wait for the installed app on Spaces',
    'Spaces is visible and the service worker controls navigation',
    async () => {
      await a.see(H.spaceStart);
      await expect
        .poll(
          () => a.page.evaluate(() => !!navigator.serviceWorker.controller),
          { timeout: 20000 }
        )
        .toBe(true);
    }
  );
  try {
    await d.step(
      ['offline', 'Offline', 'A'],
      'Disconnect this browser and reopen Spaces',
      'The tabs and Spaces reopen with a connection notice',
      async () => {
        await ctx.setOffline(true);
        await a.page.reload();
        await a.see(H.tabProfile);
        await a.see(H.spaceStart);
        await a.see(H.statusConnectionMissing);
      }
    );
    await d.step(
      ['preferences', 'Offline', 'A'],
      'Open Settings while offline',
      'Device settings remain available',
      async () => {
        await chooseGlobalMenuItem(a.ui, H.globalMenuSettings, 15000);
        await a.see(H.settingsWorkOfflineSwitch);
      }
    );
  } finally {
    await ctx.setOffline(false);
  }
  await d.step(
    ['online', 'Recovery', 'A'],
    'Reopen after reconnecting',
    'Spaces reopens with the tabs and the connection notice clears',
    async () => {
      await a.page.reload();
      await a.see(H.settingsWorkOfflineSwitch);
      await a.goto('/');
      await a.see(H.tabProfile);
      await a.see(H.spaceStart);
      await a.absent(H.statusConnectionMissing);
    }
  );
}
async function lesson(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const prompt = 'practice-prompt';
  await d.step(
    ['syllabus', 'Quoridor', 'A'],
    'Choose How to play',
    'The syllabus offers a beginner lesson and later skill checks',
    async () => {
      await a.hit(H.gameMenu('quoridor'), H.gameChoice('how-to-play'));
      await a.see('practice-lesson-1', 'Advance your pawn');
      await a.see('practice-lesson-9', 'Beat the runners');
    }
  );
  await d.step(
    ['move', 'Lesson', 'A'],
    'Begin the first lesson',
    'South can move from e1 to e2',
    async () => {
      await a.hit('practice-lesson-1');
      await a.see(prompt, 'from e1 to e2');
      await a.see('practice-board-action-e2');
    }
  );
  await d.step(
    ['sideways', 'Lesson', 'A'],
    'Try moving sideways instead',
    'The lesson offers another try in the original position',
    async () => {
      await a.loc('practice-board-action-f1').press('Enter');
      await a.see(prompt, 'Try again');
      await a.absent('practice-next');
    }
  );
  await d.step(
    ['advance', 'Lesson', 'A'],
    'Move forward to e2',
    'The lesson completes and the next step unlocks',
    async () => {
      await a.loc('practice-board-action-e2').press('Enter');
      await a.see(prompt, 'Lesson complete');
      await a.see('practice-next');
    }
  );
  await d.step(
    ['wall', 'Lesson', 'A'],
    'Continue to the next lesson',
    'The companion teaches wall placement',
    async () => {
      await a
        .loc('practice-next')
        .filter({ visible: true })
        .first()
        .press('Enter');
      await a.see(prompt, 'place the wall');
    }
  );
}
async function stalemate(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const prompt = 'practice-prompt';
  const moveQueen = async (to: string) => {
    await a.loc('practice-board-square-d7').press('Enter');
    await a.loc('practice-board-square-' + to).press('Enter');
  };
  await d.step(
    ['syllabus', 'Chess', 'A'],
    'Choose How to play',
    'The syllabus runs from the first pawn move to saving a draw',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('how-to-play'));
      await a.see('practice-lesson-1', 'Advance a pawn');
      await a.see('practice-lesson-14');
    }
  );
  await d.step(
    ['challenge', 'Lesson', 'A'],
    'Open Avoid stalemate',
    'White must finish with checkmate, not a draw',
    async () => {
      await a.hit('practice-lesson-10');
      await a.see(prompt, 'not a draw');
      await a.see('practice-board-square-d7');
    }
  );
  await d.step(
    ['stalemate', 'Lesson', 'A'],
    'Move the queen to c7',
    'The move is named as a stalemate and the queen returns to d7',
    async () => {
      await moveQueen('c7');
      await a.see(prompt, 'That is stalemate');
      await a.absent('practice-next');
    }
  );
  await d.step(
    ['checkmate', 'Lesson', 'A'],
    'Move the queen to d8 instead',
    'Checkmate completes the lesson',
    async () => {
      await moveQueen('d8');
      await a.see(prompt, 'Lesson complete');
      await a.see('practice-next');
    }
  );
}
async function damageGuestCache() {
  const storage = await navigator.storage.getDirectory();
  const folders = [await storage.getDirectoryHandle('sqlite-web')];
  let files = 0;
  for (const dir of folders) {
    for await (const entry of dir.values()) {
      if (entry.kind === 'directory') {
        folders.push(await dir.getDirectoryHandle(entry.name));
        continue;
      }
      const file = await dir.getFileHandle(entry.name);
      const writer = await file.createWritable();
      await writer.write(new Uint8Array(4096).fill(0xa5));
      await writer.close();
      files++;
    }
  }
  return files;
}
async function damagedDevice(a: Player) {
  await a.verify('Disposable browser has saved application data', async () => {
    let files = 0;
    await expect
      .poll(
        async () => {
          try {
            files = await a.page.evaluate(damageGuestCache);
            return true;
          } catch (error) {
            if (!String(error).includes('NoModificationAllowedError'))
              throw error;
            return false;
          }
        },
        {
          timeout: 15000,
          message: 'Wait for the app to release its database files',
        }
      )
      .toBe(true);
    expect(files).toBeGreaterThan(0);
    return String(files) + ' local files made unreadable';
  });
}
async function unusable(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['before', 'Recovery', 'A'],
    'Use the guest account on this device',
    'The profile and preferences have loaded',
    async () => {
      await profile(a);
      await avatar(a);
    }
  );
  await d.step(
    ['reopen', 'Recovery', 'A'],
    'Reopen after the local database becomes unreadable',
    'The guest shell opens on Spaces with working tabs',
    async () => {
      expect(new URL(a.page.url()).origin).toBe(d.stack.web);
      await a.goto('/favicon.ico');
      expect(new URL(a.page.url()).origin).toBe(d.stack.web);
      await damagedDevice(a);
      await a.goto('/');
      await a.see(H.spaceStart);
      await a.see(H.tabSpaces);
      await a.see(H.tabProfile);
    }
  );
  await d.step(
    ['settings', 'Recovery', 'A'],
    'Open settings after recovery',
    'The offline preference is available',
    async () => {
      await chooseGlobalMenuItem(a.ui, H.globalMenuSettings, 15000);
      await a.see(H.settingsWorkOfflineSwitch);
    }
  );
}
export const firstUse: Plan[] = [
  {
    spec: journey({
      id: 'storage-recovery',
      title: 'Reopen with unusable device data',
      description:
        'A disposable guest profile reopens on Spaces after the local SQLite cache becomes unreadable.',
      features: ['navigation', 'recovery'],
      routes: ['/', '/profile', '/more/settings'],
      roles: ['Returning guest'],
      states: ['local data', 'unusable storage', 'reopen', 'settings'],
      sources: ['runtime/opening-readiness'],
    }),
    perform: unusable,
  },

  {
    spec: journey({
      id: 'guest-defaults',
      title: 'Meet two new guests',
      description:
        'Inspect the generated usernames and profile images before changing anything.',
      roles: ['New guest', 'New guest'],
      features: ['profile', 'account'],
      routes: ['/', '/profile'],
      states: ['fresh', 'avatar', 'distinct names'],
      sources: ['profile/profile-defaults'],
    }),
    perform: defaults,
  },
  {
    spec: journey({
      id: 'offline-open',
      title: 'Reopen without a network',
      description:
        'Reopen Spaces and Settings after network loss and restore connectivity.',
      roles: ['Returning guest'],
      features: ['navigation', 'account', 'recovery'],
      routes: ['/', '/profile', '/more/settings'],
      states: ['offline', 'cached', 'reconnected'],
      sources: ['runtime/offline-open'],
    }),
    perform: offline,
  },
  {
    spec: journey({
      id: 'learn-quoridor',
      title: 'Learn the first Quoridor move',
      description:
        'Try an incorrect move, correct it by keyboard and unlock the first wall lesson.',
      roles: ['Learner'],
      features: ['games', 'quoridor'],
      routes: spaceRoutes,
      states: ['syllabus', 'retry', 'completed', 'unlocked'],
      sources: ['quoridor/learning-quoridor'],
    }),
    perform: lesson,
  },
  {
    spec: journey({
      id: 'learn-stalemate',
      title: 'Tell checkmate from stalemate in a chess lesson',
      description:
        'Throw a won practice position away with a stalemate, read why, then finish it with checkmate.',
      roles: ['Learner'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['syllabus', 'retry', 'completed'],
      sources: ['chess/learning-chess'],
    }),
    perform: stalemate,
  },
];
async function draft(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['draft', 'Authoring', 'A'],
    'Create a private Sokoban puzzle',
    'The starter draft has a solvable board with a worker on B3',
    async () => {
      await a.hit(
        H.gameMenu('sokoban'),
        H.gameChoice('puzzle-build'),
        'content-create-puzzle'
      );
      await a.see('content-author');
      await a.see('sokoban-ready', 'Solvable');
      await a.attribute('sokoban-square-B3', 'aria-label', 'B3: floor, worker');
    }
  );
  return a;
}
async function correct(d: Director) {
  const a = await draft(d);
  await d.step(
    ['erase', 'Validation', 'A'],
    'Erase the only worker',
    'A missing worker blocks playtesting and the editor explains the correction',
    async () => {
      await a.hit('sokoban-tool-erase', 'sokoban-square-B3');
      await a.see('sokoban-correction-needs_worker', 'needs a worker');
      await a.absent('sokoban-ready');
    }
  );
  await d.step(
    ['restore', 'Validation', 'A'],
    'Put the worker back',
    'The warning clears and the board is solvable in two moves',
    async () => {
      await a.hit('sokoban-tool-worker', 'sokoban-square-B3');
      await a.see('sokoban-ready', '2 moves');
      await a.absent('sokoban-correction-needs_worker');
    }
  );
}
async function rename(a: Player, name: string) {
  await a.hit('content-author-open-details');
  await a.ui.get('content-title').input(name);
  await a.hit('content-details-done');
  await a.see('content-author-title', name);
  await a.see('content-draft-save-status', 'Saved');
}
async function edits(d: Director) {
  const a = await draft(d);
  await d.step(
    ['river', 'Editing', 'A'],
    'Name the draft River',
    'The first title saves on this device',
    () => rename(a, 'River')
  );
  await d.step(
    ['valley', 'Editing', 'A'],
    'Rename the puzzle Valley',
    'The new draft title is saved',
    () => rename(a, 'Valley')
  );
  await d.step(
    ['undo', 'History', 'A'],
    'Undo the rename',
    'The title returns to River and redo is available',
    async () => {
      await a.hit('content-undo-draft-edit');
      await a.see('content-author-title', 'River');
      await expect(a.loc('content-redo-draft-edit')).toBeEnabled();
    }
  );
  await d.step(
    ['copies', 'History', 'A'],
    'Inspect the saved copies',
    'Both River and Valley remain available',
    async () => {
      await a.hit('content-open-copies');
      await a.see('content-author-copies', 'River');
      await a.see('content-author-copies', 'Valley');
    }
  );
  await d.step(
    ['redo', 'History', 'A'],
    'Close copies and redo the title change',
    'The draft returns to Valley',
    async () => {
      await a.hit('content-step-done', 'content-redo-draft-edit');
      await a.see('content-author-title', 'Valley');
    }
  );
}
firstUse.push(
  {
    spec: journey({
      id: 'missing-worker',
      title: 'Repair a Sokoban board',
      description:
        'Inspect the board correction when the only worker is erased, then restore the worker.',
      roles: ['Puzzle creator'],
      features: ['games', 'sokoban', 'puzzles'],
      routes: spaceRoutes,
      states: ['solvable', 'missing worker', 'corrected'],
      sources: ['sokoban/check-boards'],
    }),
    perform: correct,
  },
  {
    spec: journey({
      id: 'draft-history',
      title: 'Keep both draft titles',
      description:
        'Rename a puzzle, undo the edit, inspect copies and redo the change.',
      roles: ['Puzzle creator'],
      features: ['games', 'sokoban', 'puzzles'],
      routes: spaceRoutes,
      states: ['saved', 'renamed', 'undone', 'copies', 'redone'],
      sources: ['puzzles/edit-draft-history'],
    }),
    perform: edits,
  }
);

async function graceDeadline(d: Director) {
  const a = await checkout(d);
  const started = await a.page.evaluate(() => Date.now());
  await d.step(
    ['disconnect', 'Offline', 'A'],
    'Disconnect the member during the trial',
    'The device has paid access when it loses its connection',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.attribute(H.billingTier, 'data-tier', 'paid');
    }
  );
  for (const [days, tier] of [
    [6, 'paid'],
    [8, 'free'],
  ] as const) {
    await d.step(
      ['day-' + String(days), 'Offline', 'A'],
      'Reopen billing after advancing only the offline device clock by ' +
        String(days) +
        ' days from checkout',
      'The cached membership grants ' + tier + ' access',
      async () => {
        await a.page.clock.setFixedTime(started + days * 86400000);
        await a.page.reload();
        await a.see(H.statusConnectionMissing);
        await a.attribute(H.billingTier, 'data-tier', tier);
      }
    );
  }
}
firstUse.push({
  spec: journey({
    id: 'offline-grace',
    title: 'Plus on an offline device',
    description:
      'Disconnect immediately after signup and reopen billing six and eight days later using the browser clock. The local service stays on its own clock.',
    roles: ['Subscriber'],
    features: ['account', 'billing', 'recovery'],
    routes: ['/more/account', '/more/billing'],
    states: ['trial', 'offline', 'paid', 'free'],
    sources: ['billing/grace-ends'],
  }),
  perform: graceDeadline,
});
