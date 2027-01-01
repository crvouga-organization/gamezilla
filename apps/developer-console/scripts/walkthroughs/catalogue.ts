import { expect } from '@playwright/test';
import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import { LICHESS_FILE_FIXTURES as sample } from '@product/chess-root-harness/lichess-file-fixtures';
import { journey } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { grantAccess } from './actions/account-actions';
import { open } from './actions/people';

const hub = '/admin/puzzles';
const fileName = 'walkthrough-sample.csv';
async function editor(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['editor', 'Team', 'A'],
    'Select the seeded catalogue editor',
    'The local team identity completes consent and sees the game list',
    async () => {
      await openSignInOptions(a.ui);
      await a.hit(H.authMethodGoogle);
      await a.page.waitForURL((u) => u.origin === d.stack.idp.google);
      await a.hit('oauth-mock-account-admin-gmail-com');
      await grantAccess(a, d.stack.web);
      await a.see(H.accountSignOut);
      await a.goto(hub);
      await a.see('catalogue-game-chess');
    }
  );
  await d.step(
    ['chess', 'Catalogue', 'A'],
    'Open the chess catalogue',
    'The load page separates the saved file from the puzzle pool',
    async () => {
      await a.hit('catalogue-game-chess');
      await a.see('puzzle-load-content');
      await a.see('puzzle-load-source');
    }
  );
  return a;
}
async function choose(d: Director, a: Player, batches = 1, motifs?: string) {
  await d.step(
    ['source', 'File', 'A'],
    'Open the source file page',
    'The editor can choose a CSV for the chess catalogue',
    async () => {
      await a.hit('puzzle-load-source');
      await a.see('puzzle-source-place');
      await a.loc('puzzle-load-file').waitFor({ state: 'attached' });
    }
  );
  await d.step(
    ['choose', 'File', 'A'],
    motifs
      ? 'Select the chess rules fixture'
      : batches === 1
        ? 'Choose three legal examples and one broken row'
        : 'Select a long catalogue for a batch import',
    'A chosen source offers saving before it can be loaded',
    async () => {
      const csv =
        motifs ??
        [
          sample.header,
          ...Array.from({ length: batches }, (_, i) =>
            sample.puzzles(i + 3)
          ).flat(),
          sample.broken(2),
          '',
        ].join('\n');
      await a
        .loc('puzzle-load-file')
        .locator('input[type=file]')
        .setInputFiles({
          name: fileName,
          mimeType: 'text/csv',
          buffer: Buffer.from(csv),
        });
      await a.see('puzzle-source-chosen', fileName);
      await a.see('puzzle-source-save');
      await a.absent('puzzle-load-start');
    }
  );
}
async function save(d: Director, a: Player) {
  await d.step(
    ['save', 'File', 'A'],
    'Save to the local object store',
    'The file is recorded separately from puzzle processing',
    async () => {
      await a.hit('puzzle-source-save');
      await a.see('puzzle-load-source', fileName);
      await a.absent('puzzle-source-save');
    }
  );
}
async function load(d: Director, a: Player, again: boolean) {
  const counter = again ? 'puzzle-load-updated' : 'puzzle-load-added';
  await d.step(
    [again ? 'replace' : 'process', 'Load', 'A'],
    again ? 'Load the same source again' : 'Start loading the saved source',
    again
      ? 'Three existing puzzles are updated'
      : 'Three playable puzzles are added and one broken puzzle is counted',
    async () => {
      await a.hit('puzzle-load-start');
      await expect(a.loc('puzzle-load-content')).toHaveAttribute(
        'data-stage',
        'finished',
        { timeout: 50000 }
      );
      await a.see('puzzle-load-result');
      await a.see(counter, '3');
      await a.see('puzzle-load-broken', '1');
      await a.verify('Processing ends', async () => {
        await expect(a.loc('puzzle-load-start')).toBeEnabled({
          timeout: 30000,
        });
        return 'The editor can start a new load';
      });
    }
  );
}
export async function motifs(d: Director, csv: string) {
  const a = await editor(d);
  await choose(d, a, 1, csv);
  await save(d, a);
  await d.step(
    ['import', 'Catalogue', 'A'],
    'Load the named chess puzzles',
    'All nine legal positions are added to the isolated catalogue',
    async () => {
      await a.hit('puzzle-load-start');
      await expect(a.loc('puzzle-load-content')).toHaveAttribute(
        'data-stage',
        'finished',
        { timeout: 50000 }
      );
      await a.see('puzzle-load-added', '9');
    }
  );
  return a;
}
async function catalogueLoad(d: Director) {
  const a = await editor(d);
  await choose(d, a);
  await save(d, a);
  await d.step(
    ['available', 'File', 'A'],
    'Return to the selected game',
    'The saved file is available to load',
    async () => {
      await a.page.reload();
      await a.see('puzzle-load-source', fileName);
      await a.see('puzzle-load-start');
    }
  );
  await load(d, a, false);
  await d.step(
    ['reload', 'Load', 'A'],
    'Reopen this catalogue',
    'The last result survives navigation',
    async () => {
      await a.page.reload();
      await a.see('puzzle-load-added', '3');
      await a.see('puzzle-load-broken', '1');
    }
  );
  await load(d, a, true);
}
export const catalogue: Plan[] = [
  {
    spec: journey({
      id: 'catalogue-load',
      title: 'Import a small chess catalogue',
      description:
        'Use the local team account to select a game, upload a Lichess CSV, check failures and repeat the import.',
      roles: ['Catalogue editor'],
      routes: ['/more/account', '/sso-callback', hub, hub + '/chess'],
      states: [
        'game selection',
        'source chosen',
        'saved',
        'added',
        'broken',
        'updated',
      ],
      features: ['games', 'catalogue', 'puzzles'],
      sources: [
        'chess/lichess-file',
        'play/puzzle-adding',
        'play/puzzle-adding-game-choice',
        'play/puzzle-file-saving',
        'play/puzzle-file-reuse',
        'play/puzzle-file-checking',
        'play/puzzle-load-progress',
        'play/puzzle-load-updates',
        'play/puzzle-loading-return',
      ],
    }),
    perform: catalogueLoad,
  },
];
async function stay(d: Director) {
  const a = await editor(d);
  await choose(d, a);
  const release = Promise.withResolvers<void>();
  let waiting = false;
  const url = d.stack.api + '/api/blobs/**';
  await a.page.route(url, async (route) => {
    if (route.request().method() === 'PUT') {
      waiting = true;
      await release.promise;
    }
    await route.continue();
  });
  try {
    await d.step(
      ['pending', 'Save', 'A'],
      'Start a save with a slow upload',
      'The editor sees the upload in progress',
      async () => {
        await a.hit('puzzle-source-save');
        await a.see('puzzle-source-saving');
        await expect.poll(() => waiting).toBe(true);
      }
    );
    await d.step(
      ['leave', 'Save', 'A'],
      'Try to leave during the upload',
      'A separate decision offers staying or abandoning the operation',
      async () => {
        await a.hit(H.navBack);
        await a.see('pending-navigation-leave');
        await a.see('pending-navigation-stay');
      }
    );
    await d.step(
      ['stay', 'Save', 'A'],
      'Stay on the page',
      'The file continues uploading and the warning clears',
      async () => {
        await a.hit('pending-navigation-stay');
        await a.absent('pending-navigation-leave');
        await a.see('puzzle-source-saving');
      }
    );
  } finally {
    release.resolve();
  }
  await d.step(
    ['complete', 'Save', 'A'],
    'Allow the original upload to complete',
    'The saved file is offered for loading',
    async () => {
      await a.see('puzzle-load-source', fileName);
      await a.see('puzzle-load-start');
      await a.page.unroute(url);
    }
  );
}
catalogue.push({
  spec: journey({
    id: 'catalogue-stay',
    title: 'A file is still uploading',
    description:
      'Ask to leave mid-upload and stay to complete the original save.',
    roles: ['Catalogue editor'],
    routes: ['/more/account', '/sso-callback', hub, hub + '/chess'],
    states: ['uploading', 'confirm departure', 'stay', 'saved'],
    features: ['games', 'catalogue', 'puzzles'],
    sources: ['play/puzzle-file-leaving', 'app-shell/stored-files'],
  }),
  perform: stay,
});
async function stopLoad(d: Director) {
  const a = await editor(d);
  await choose(d, a, 1000);
  await save(d, a);
  await d.step(
    ['progress', 'Load', 'A'],
    'Start loading three thousand puzzles',
    'The running addition offers Stop once processing begins',
    async () => {
      await a.hit('puzzle-load-start');
      await a.see('puzzle-load-stop');
      await expect(a.loc('puzzle-load-stop')).toBeEnabled();
    }
  );
  await d.step(
    ['ask', 'Load', 'A'],
    'Ask to stop this import',
    'A confirmation explains that completed batches stay available',
    async () => {
      await a.hit('puzzle-load-stop');
      await a.see('puzzle-load-stop-modal', 'stay available');
      await a.see('puzzle-load-stop-cancel');
    }
  );
  await d.step(
    ['stop', 'Load', 'A'],
    'Confirm and inspect the catalogue',
    'The load stops, a new run is available and no further stop is offered',
    async () => {
      await a.hit('puzzle-load-stop-confirm');
      await a.attribute('puzzle-load-content', 'data-stage', 'stopped');
      await a.see('puzzle-load-start');
      await a.absent('puzzle-load-stop');
    }
  );
}
catalogue.push({
  spec: journey({
    id: 'catalogue-stop',
    title: 'Stop a catalogue import',
    description:
      'Stop an ongoing multi-batch load from a generated legal chess file and inspect the resulting controls.',
    roles: ['Catalogue editor'],
    features: ['games', 'catalogue', 'puzzles'],
    routes: ['/more/account', '/sso-callback', hub, hub + '/chess'],
    states: ['processing', 'confirmation', 'stopped'],
    sources: ['play/puzzle-load-controls'],
  }),
  perform: stopLoad,
});
