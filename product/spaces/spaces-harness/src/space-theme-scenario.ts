import sql, { retypeSql } from '@platform/sql-shared/sql';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { ruleOwnerKey } from '@product/permissions-shared/access-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { mutationEnvFor } from '@product/permissions-shared/world';
import { spaceThemeRunner } from '@product/spaces-server/space-theme-runner';
import { setSpaceThemeMutation } from '@product/spaces-shared/space-settings-mutations';
import { actorPage } from '@product/test-world-harness/actor-page';
import type { ProductHarness } from '@product/test-world-harness/harness';

export async function enableThemes(s: ProductHarness) {
  const db = s.harness.serverSql.sqlClient;
  const now = new Date(s.session.scheduler.clock.now()).toISOString();
  await db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
    VALUES ('access_rules_active', 'true', ${now}, ${now})`);
  await db.run(sql`INSERT INTO permissions_rules (id, revision, settings, created_at, updated_at)
    VALUES (${ruleOwnerKey(null)}, 1,
      ${JSON.stringify({ [PERMISSION.spacesApplyTheme]: { value: true } })}, ${now}, ${now})`);
}

export async function chooseThemeControl(
  s: ProductHarness,
  selector: string,
  label: string
) {
  const page = await actorPage(s, 'alice');
  const options = page.querySelectorAll<HTMLElement>(
    `[data-actor="alice"] ${selector}`
  );
  const item = [...options].find((element) => element.textContent === label);
  if (!item) throw new Error(`Missing ${label}`);
  item.click();
  await s.session.waitForIdle();
}

export async function themeSpace(s: ProductHarness) {
  const [space] = await s.harness.serverSql.sqlClient.query(sql<{
    id: string;
    theme: string | null;
  }>`
    SELECT id, theme FROM spaces
    WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL
    ORDER BY id LIMIT 1
  `);
  if (!space) throw new Error('Expected a live space');
  return space;
}

export async function themeActor(s: ProductHarness, actor: string) {
  const handle = s.actors.get(actor);
  const id = await handle?.memberId();
  const deviceId = await handle?.deviceId();
  if (!id || !deviceId) throw new Error('Missing space participant');
  return {
    ...mutationEnvFor(
      'account without a subscription',
      s.session.scheduler.clock.now()
    ),
    actorId: id,
    accountId: id,
    deviceId,
    rooms: s.harness.roomNode.services,
  };
}

export async function currentSpaceTheme(s: ProductHarness, actor: string) {
  const env = await themeActor(s, actor);
  const { id } = await themeSpace(s);
  const db = s.harness.serverSql.sqlClient;
  const result = await spaceThemeRunner.run(
    {
      db: { query: (q) => db.query(retypeSql<Record<string, unknown>>(q)) },
      env,
    },
    { spaceId: id }
  );
  return (isComputedResult(result) ? result.value : result).theme;
}

export async function sendSpaceTheme(
  s: ProductHarness,
  actor: string,
  theme: 'aurora' | 'twilight' | 'default',
  spaceControl: { clientId: string; token: string }
) {
  const env = await themeActor(s, actor);
  const { id } = await themeSpace(s);
  const { tx } = wrapMutationDb(s.harness.serverSql.sqlClient, env);
  await setSpaceThemeMutation.run(
    { tx, env },
    { spaceId: id, theme, spaceControl }
  );
}

export async function setThemeAccess(s: ProductHarness, enabled: boolean) {
  const db = s.harness.serverSql.sqlClient;
  await db.run(
    sql`UPDATE permissions_rules SET revision = revision + 1, settings = ${JSON.stringify({ [PERMISSION.spacesApplyTheme]: { value: enabled } })} WHERE id = ${ruleOwnerKey(null)}`
  );
}

export async function changeThemeHost(s: ProductHarness, actor: string) {
  const { id } = await themeSpace(s);
  const { deviceId, accountId } = await themeActor(s, actor);
  await s.harness.serverSql.sqlClient.run(
    sql`UPDATE spaces SET host_id = ${deviceId}, host_member_id = ${accountId}, host_account_id = ${accountId} WHERE id = ${id}`
  );
}
