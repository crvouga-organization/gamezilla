import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  type Persona,
  parsePersona,
} from '@product/synthetic-population-shared/persona';
import sql from '@platform/sql-shared/sql';
import { syntheticGameView } from './synthetic-game-actions';
import { syntheticUserActor } from './synthetic-sign-in-actions';

export async function syntheticBoardOf(s: ProductHarness, name: string) {
  const actor = syntheticUserActor(name);
  await bringToFront(s, actor);
  return syntheticGameView(s, actor);
}

export async function syntheticPersonaOf(
  s: ProductHarness,
  name: string
): Promise<Persona | null> {
  const rows = await s.harness.serverSql.sqlClient.query(
    sql<{
      personality: unknown;
    }>`SELECT personality FROM population_users WHERE username = ${name} AND deleted_at IS NULL`
  );
  if (rows[0] === undefined)
    throw new Error(`No Synthetic User is called ${name}`);
  const raw = rows[0].personality;
  return parsePersona(typeof raw === 'string' ? JSON.parse(raw) : raw);
}

export async function syntheticSpacesOf(
  s: ProductHarness,
  name: string
): Promise<readonly { readonly ended: boolean }[]> {
  const rows = await s.harness.serverSql.sqlClient.query(
    sql<{
      stopped_at: string | null;
    }>`SELECT COALESCE(sp.stopped_at, sp.ended_at) AS stopped_at FROM spaces AS sp JOIN population_users AS u ON u.account_id = sp.host_member_id WHERE u.username = ${name} AND u.deleted_at IS NULL AND sp.deleted_at IS NULL ORDER BY sp.created_at, sp.id`
  );
  return rows.map((row) => ({ ended: row.stopped_at !== null }));
}
