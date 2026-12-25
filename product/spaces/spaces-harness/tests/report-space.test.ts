import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { turnSpaceDiscovery } from '@product/spaces-harness/space-actions';
import { spacesHarnessSlice } from '@product/spaces-harness/spaces-harness-slice';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { openHarness } from '@product/test-world-harness/open-harness';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

const system = defineProductSystem(
  composeHarnessSlices('spaces', [
    { name: 'profile', sub: PROFILE_SUB },
    spacesHarnessSlice({
      games: [],
      clients: [],
      blocks: FRIENDS_BLOCK_RELATION,
    }),
    {
      name: 'friends',
      sub: {
        ...FRIENDS_SUB,
        queries: FRIENDS_SUB.queries.filter((query) =>
          FRIENDS_SUB.sessionQueries?.includes(query.name)
        ),
      },
    },
    {
      name: 'billing',
      sub: {
        name: 'billing',
        tables: BILLING_TABLES,
        queries: [],
        topicMap: {},
        mutations: async () => [],
      },
    },
  ])
);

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
  const now = new Date(s.session.scheduler.clock.now()).toISOString();
  await s.harness.serverSql.sqlClient.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES (${account}, 'alice', 'alice', ${now}, ${now})
  `);
  await ui.get(Handles.spaceStart).tap();
  await ui.get(Handles.spaceActive).expect.visible();
  const id = (await readSpaceLink(s, 'alice'))?.split('/').at(-1);
  if (!id) throw new Error('No open space');
  return { host: account, id };
}

async function discover(s: ProductHarness) {
  const { account, ui } = await lobby(s, 'bob');
  const page = await actorPage(s, 'bob');
  const tabs = page.querySelectorAll<HTMLElement>(
    '[data-actor="bob"] [role="tab"]'
  );
  const tab = [...tabs].find((item) => item.textContent === 'Discover');
  if (!tab) throw new Error('Missing Discover tab');
  tab.click();
  await s.session.waitForIdle();
  return { reporter: account, ui, page };
}

test('reporting a recommended space blocks the host and sends the exact space for review', async () => {
  await using s = await openHarness(system, { mode: 'fast' });
  await s.apply(signInWithGoogle, 'alice');
  const { host, id } = await s.read(hostSpace);
  await s.apply(turnSpaceDiscovery, 'alice');
  await s.apply(signInWithGoogle, 'bob');
  const { reporter, ui, page } = await s.read(discover);
  const report = ui.get(`report-space-${id}`);
  const join = ui.get(`recommended-space-join-${id}`);
  await join.expect.visible();
  await report.tap();
  await ui.get('report-content-cancel').tap();
  await join.expect.visible();
  expect(await s.read(reports)).toEqual([]);
  expect(await s.read(blocks)).toEqual([]);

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
  await ui
    .get('recommended-spaces-section')
    .expect.text('Nothing to discover yet', { exact: false });
  await report.expect.hidden();
  await join.expect.hidden();
}, 30_000);
