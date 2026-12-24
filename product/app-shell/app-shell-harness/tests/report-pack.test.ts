import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import {
  noLocalReports,
  sharedBlockStored,
} from '@product/friends-harness/relationship-reads';
import {
  authorJourneyPuzzle,
  createJourneyDraft,
  publishJourneyDraft,
} from '@product/game-puzzle-harness/content-journey-authoring';
import {
  type ContentJourneyDevice,
  contentAttribute,
  contentTap,
  leaveContentStage,
  openContentPlace,
} from '@product/game-puzzle-harness/content-journey-device';
import { discoverJourneyContent } from '@product/game-puzzle-harness/content-journey-discovery';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openContentLibrary } from '@product/app-shell-harness/content-library-navigation';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { SOKOBAN_JOURNEY_BOARD } from '@product/sokoban-harness/sokoban-journey-board';
import { startSpace } from '@product/spaces-harness/space-actions';
import sql from '@platform/sql-shared/sql';
import { openHarness } from './open-app-harness';

const gameId = 'sokoban';

async function library(
  s: OpenHarness,
  actor: string,
  section: 'build' | 'play'
) {
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  const ui = await s.read(actorUi, actor);
  await openContentLibrary(ui, gameId, section);
  return { ui, timeoutMs: JOURNEY_WAIT_MS };
}

async function publish(device: ContentJourneyDevice) {
  const puzzle = await authorJourneyPuzzle({
    device,
    title: 'Crate',
    board: SOKOBAN_JOURNEY_BOARD,
    onCreated: () => undefined,
  });
  await device.ui.get('content-edit-working-draft').expect.visible();
  await device.ui.get('report-puzzle-' + puzzle.revisionId).expect.hidden();
  await leaveContentStage(device);
  await createJourneyDraft(device, 'pack', 'Warehouse');
  await contentTap(device, 'content-add-puzzle-' + puzzle.revisionId);
  const pack = await publishJourneyDraft(device, 'Warehouse');
  await device.ui.get('content-edit-working-draft').expect.visible();
  await device.ui.get('report-puzzle-' + pack.revisionId).expect.hidden();
  return { puzzle, pack };
}

test('a signed-in player cannot report a bundled pack or its puzzles', async () => {
  await using s = await openHarness();
  const device = await library(s, 'alice', 'play');
  const game = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
  const starter = requirePresent(
    game?.puzzleContent?.starterPacks?.[0],
    'pack'
  );
  await contentTap(
    device,
    'content-bundled-bundled:' + gameId + ':' + starter.id
  );
  await device.ui.get('content-pack-puzzles').expect.visible();
  const id = await contentAttribute(
    device,
    'content-edition',
    'data-revisionid'
  );
  expect(await device.ui.get('report-puzzle-' + id).isVisible()).toBe(false);
  await contentTap(device, 'content-pack-next');
  const source = await contentAttribute(
    device,
    'content-attempt',
    'data-sourceid'
  );
  await openContentPlace(device, 'progress');
  expect(await device.ui.get('report-puzzle-' + source).isVisible()).toBe(
    false
  );
}, 120_000);

async function cancelReport(device: ContentJourneyDevice, revisionId: string) {
  await contentTap(device, 'report-puzzle-' + revisionId);
  await device.ui.get('report-content-submit').expect.text('Report and block');
  await contentTap(device, 'report-content-cancel');
  await device.ui.get('report-content-submit').expect.hidden();
}

test('only confirming a report on another player’s edition blocks the author and submits that revision', async () => {
  await using s = await openHarness();
  const { puzzle, pack } = await publish(await library(s, 'alice', 'build'));
  const peer = await library(s, 'bob', 'play');
  const author = requirePresent(await s.read(accountIdOf, 'alice'), 'author');
  const reporter = requirePresent(await s.read(accountIdOf, 'bob'), 'reporter');
  const reports = sql<{
    subject_id: string;
    target_kind: string;
    target_id: string;
    reason: string;
    evidence: string | null;
  }>`SELECT subject_id, target_kind, target_id, reason, evidence FROM friends_reports WHERE reporter_id = ${reporter}`;
  await discoverJourneyContent(peer, puzzle.revisionId);
  await openContentPlace(peer, 'progress');
  await cancelReport(peer, puzzle.revisionId);
  await leaveContentStage(peer);
  await discoverJourneyContent(peer, pack.revisionId);
  await peer.ui.get('content-pack-puzzles').expect.visible();
  await cancelReport(peer, pack.revisionId);
  await s.read((h) => h.session.waitForIdle());
  expect(await s.read(sharedBlockStored, reporter, author)).toBe(false);
  expect(
    await s.read((h) => h.harness.serverSql.sqlClient.query(reports))
  ).toEqual([]);
  await contentTap(peer, 'report-puzzle-' + pack.revisionId);
  await contentTap(peer, 'report-content-submit');
  const rows = await s.until(
    (h) => h.harness.serverSql.sqlClient.query(reports),
    {
      pred: (rows) => rows.length > 0,
    }
  );
  expect(rows).toEqual([
    {
      subject_id: author,
      target_kind: 'puzzle',
      target_id: pack.revisionId,
      reason: 'content',
      evidence: pack.title,
    },
  ]);
  expect(await s.read(sharedBlockStored, reporter, author)).toBe(true);
  expect(await s.read(noLocalReports, 'bob')).toBe(true);
}, 120_000);
