import { expect } from 'bun:test';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import sql from '@platform/sql-shared/sql';
import {
  CLIENT_CONFIG_KEYS,
  ClientConfigKey,
} from '@product/app-config-shared/client-config-keys';
import type { ClientConfigDbRow } from '@product/app-config-shared/parse-client-config';
import { parseClientConfigRows } from '@product/app-config-shared/parse-client-config';
import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import {
  expectVisible,
  JOURNEY_WAIT_MS,
} from '@product/app-shell-harness/journey-gestures';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { Handles } from '@product/test-ids-shared/handles';
import { checkPlanPolicy } from './check-plan-policy';
import { eventually, Then, WARMUP_MS } from './define';
import type { LiveWorld } from './live-world';
import { requireSecret } from './live-world';
import { wallWait } from './wall-wait';

const RETRY_MS = 5_000;

export async function liveRows(): Promise<readonly ClientConfigDbRow[]> {
  const { pool, sqlClient } = createPgPool({
    connectionString: requireSecret('DATABASE_URL'),
    dbScope: appPostgresDbScope(),
    max: 1,
  });
  try {
    return await sqlClient.query(sql<ClientConfigDbRow>`
      SELECT id, value, deleted_at FROM client_config WHERE deleted_at IS NULL
    `);
  } finally {
    await pool.end();
  }
}

const API_ANSWERED = 'api-answered';

export async function awaitApiAnswered(w: LiveWorld): Promise<void> {
  if (w.memo.has(API_ANSWERED)) return;
  const url = `${w.origins.api}/api/health/ready`;
  const answered = await eventually(
    async () => {
      try {
        const res = await w.http.fetch(url);
        await res.body?.cancel();
        return res.status !== 502 && res.status !== 504;
      } catch {
        return false;
      }
    },
    { maxWaitMs: WARMUP_MS, retryMs: RETRY_MS, ...wallWait }
  );
  expect(answered, `${url} never answered`).toBe(true);
  w.memo.set(API_ANSWERED, true);
}

Then(
  'the app receives every required setting and the current version of the permission rules',
  async (w) => {
    await awaitApiAnswered(w);
    const rows = await liveRows();
    const ids = new Set(rows.map((row) => row.id));
    expect(CLIENT_CONFIG_KEYS.filter((k) => !ids.has(k))).toEqual([]);
    const raw = rows.find(
      (row) => row.id === ClientConfigKey.permissionPolicy
    )?.value;
    checkPlanPolicy(raw, wallWait.now());
  }
);

Then('people are offered Google sign-in and not Apple sign-in', async (w) => {
  await awaitApiAnswered(w);
  const config = parseClientConfigRows(await liveRows());
  expect(config[ClientConfigKey.googleEnabled]).toBe(true);
  expect(config[ClientConfigKey.appleEnabled]).toBe(false);
  await w.journey.open('anonymous');
  await w.journey.act('check sign-in choices', async (ui) => {
    await openSignInOptions(ui);
    await expectVisible(ui, Handles.authMethodGoogle);
    await ui
      .get(Handles.authMethodApple)
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  });
});
