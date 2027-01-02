import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { befriendInCommon } from '@product/app-shell-harness/friend-in-common';
import { turnSpaceDiscovery } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { openHarness } from './open-app-harness';

function reports(s: ProductHarness) {
  return s.harness.serverSql.sqlClient.query(sql<{
    reporter_id: string;
    subject_id: string;
    target_id: string;
    target_kind: string;
    reason: string;
  }>`
    SELECT reporter_id, subject_id, target_id, target_kind, reason
    FROM friends_reports
  `);
}

function blocks(s: ProductHarness) {
  return s.harness.serverSql.sqlClient.query(sql<{
    blocker_id: string;
    blocked_id: string;
  }>`
    SELECT blocker_id, blocked_id FROM friends_blocks WHERE deleted_at IS NULL
  `);
}

async function lobby(s: ProductHarness, actor: string) {
  const account = await accountIdOf(s, actor);
  const app = s.actors.get(actor);
  if (!account || !app) throw new Error(`Missing signed-in ${actor}`);
  await app.openLink('/');
  const ui = await actorUi(s, actor);
  await ui.get(Handles.spacesListReady).expect.visible();
  return { account, ui };
}

async function hostSpace(s: ProductHarness) {
  const { account, ui } = await lobby(s, 'alice');
  await ui.get(Handles.spaceStart).tap();
  await ui.get(Handles.spaceActive).expect.visible();
  const id = (await readSpaceLink(s, 'alice'))?.split('/').at(-1);
  if (!id) throw new Error('No open space');
  return { host: account, id };
}

async function discover(s: ProductHarness) {
  const { account, ui } = await lobby(s, 'bob');
  const page = await actorPage(s, 'bob');
  await ui.get(Handles.tabSearch).tap();
  await ui.get(Handles.searchInput).expect.visible();
  await s.session.waitForIdle();
  return { reporter: account, ui, page };
}

test('reporting a recommended space blocks the host and sends the exact space for review', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  const { host, id } = await s.read(hostSpace);
  await s.apply(turnSpaceDiscovery, 'alice');
  await s.apply(signInWithGoogle, 'bob');
  await s.read(befriendInCommon, 'alice', 'bob');
  const { reporter, ui, page } = await s.read(discover);
  const more = ui.get(`more-space-${id}`);
  const report = ui.get(`report-space-${id}`);
  const join = ui.get(`recommended-space-join-${id}`);
  await join.expect.visible();
  await more.tap();
  await report.tap();
  await ui.get('report-content-cancel').tap();
  await join.expect.visible();
  expect(await s.read(reports)).toEqual([]);
  expect(await s.read(blocks)).toEqual([]);

  await more.tap();
  await report.tap();
  await ui.get('report-content-submit').tap();
  await s.until(
    () => page.textContent?.includes('Report and block request queued') === true
  );
  const done = [...page.querySelectorAll<HTMLElement>('button')].find(
    (button) => button.textContent === 'Done'
  );
  if (!done) throw new Error('Missing report confirmation');
  done.click();
  await s.until(async (world) => (await reports(world)).length === 1);
  expect(await s.read(reports)).toEqual([
    {
      reporter_id: reporter,
      subject_id: host,
      target_id: id,
      target_kind: 'space',
      reason: 'content',
    },
  ]);
  expect(await s.read(blocks)).toEqual([
    { blocker_id: reporter, blocked_id: host },
  ]);
  await ui.get('recommended-spaces-section').expect.hidden();
  await report.expect.hidden();
  await join.expect.hidden();
}, 30_000);
