import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { ruleOwnerKey } from '@product/permissions-shared/membership-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { spacesSystem } from './spaces-system';

async function enableThemes(s: ProductHarness) {
  const db = s.harness.serverSql.sqlClient;
  const now = new Date(s.session.scheduler.clock.now()).toISOString();
  await db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
    VALUES ('membership_rules_active', 'true', ${now}, ${now})`);
  await db.run(sql`INSERT INTO permissions_rules (id, revision, settings, created_at, updated_at)
    VALUES (${ruleOwnerKey(null)}, 1,
      ${JSON.stringify({ [PERMISSION.spacesApplyTheme]: { value: true } })}, ${now}, ${now})`);
}

async function select(s: ProductHarness, selector: string, label: string) {
  const page = await actorPage(s, 'alice');
  const options = page.querySelectorAll<HTMLElement>(
    `[data-actor="alice"] ${selector}`
  );
  const item = [...options].find((element) => element.textContent === label);
  if (!item) throw new Error(`Missing ${label}`);
  item.click();
  await s.session.waitForIdle();
}

test('a guest sees the host apply and reset a theme on the open space home', async () => {
  await using s = await openHarness(spacesSystem, { mode: 'fast' });
  await s.read(enableThemes);
  await s.apply(signInWithGoogle, 'alice');
  await s.read(async (world) => world.actors.get('alice')?.openLink('/'));
  await s.apply(startSpace, 'alice');
  const link = await s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('Missing space link');
  await s.apply(joinViaLink, 'bob', link);
  const guest = await s.read(actorPage, 'bob');
  const theme = () =>
    guest.querySelector('[data-actor="bob"] [data-theme-banner="twilight"]');
  const host = await s.read(actorUi, 'alice');
  await host.get(Handles.spaceSettings).tap();
  await host.get(Handles.spaceMembersClose).expect.visible({ timeoutMs: 3000 });
  await s.read(select, '[role="tab"]', 'Theme');
  await s.read(select, '[role="radio"]', 'Twilight');
  expect(theme()).toBeNull();
  await s.read(select, 'button', 'Apply to space');
  await s.until(() => theme() !== null);
  expect(theme()?.textContent).toBeTruthy();
  await s.read(select, '[role="radio"]', 'Default');
  await s.read(select, 'button', 'Reset to default');
  await s.until(() => theme() === null);
  const bob = await s.read(actorUi, 'bob');
  await bob.get(Handles.spaceActive).expect.visible();
  expect(theme()).toBeNull();
}, 30_000);
