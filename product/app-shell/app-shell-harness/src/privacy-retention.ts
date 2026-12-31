import sql from '@platform/sql-shared/sql';
import {
  confirmDeletion,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { privacyTimePasses } from '@product/account-privacy-harness/retention-jobs';
import { AppRecovery } from '@product/app-shell-server/app-recovery';
import {
  InvestigationTrails,
  type TrailReading,
} from '@product/app-shell-server/investigation-trails';
import { ageUsername } from '@product/profile-harness/age-username';
import {
  openProfileEdit,
  setUsername,
} from '@product/profile-harness/profile-actions';
import { profileVisibleToPeople } from '@product/profile-harness/profile-visibility';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';

const recovery = (s: ProductHarness) =>
  new AppRecovery(s.harness.serverSql.sqlClient, {
    clock: s.harness.clock,
    createId: s.session.ports.createId,
    objectStore: s.harness.server.blob,
    rooms: s.harness.roomNode.services,
  });
export function fixtureRecovery<Fixture extends object>(
  resolve: (fixture: Fixture) => Pick<AppRecovery, 'save' | 'recover'>
) {
  const receipts = new WeakMap<Fixture, string>();
  const key = 'before-trouble';
  return {
    async save(fixture: Fixture): Promise<void> {
      receipts.delete(fixture);
      receipts.set(fixture, await resolve(fixture).save(key));
    },
    async restore(fixture: Fixture): Promise<void> {
      const receipt = receipts.get(fixture);
      if (receipt === undefined)
        throw new Error('Missing recovery receipt for fixture');
      await resolve(fixture).recover(key, receipt);
    },
  };
}

const checkpoint = fixtureRecovery(recovery);
const trails = (s: ProductHarness) =>
  new InvestigationTrails({
    clock: s.harness.clock,
    objectStore: s.harness.server.blob,
  });
export const prepareRecoveryCopy = scenarioAction({
  name: 'prepareRecoveryCopy',
  act: async (s, actor: string, deleted: boolean) => {
    await Promise.resolve(proveAccount.act(s, actor));
    await Promise.resolve(ageUsername.act(s, actor));
    await Promise.resolve(openProfileEdit.act(s, actor));
    await Promise.resolve(setUsername.act(s, actor, `saved_${actor}`));
    s.probes.recoveryAccountId = await signedInAccountOf(s, actor);
    await checkpoint.save(s);
    if (deleted) {
      await Promise.resolve(confirmDeletion.act(s, actor));
      await Promise.resolve(privacyTimePasses.act(s, 30 * 86_400_000));
    } else {
      await s.harness.serverSql.sqlClient.run(
        sql`UPDATE profile SET username = ${'lost'} WHERE id = ${s.probes.recoveryAccountId}`
      );
    }
  },
});
export const recoverApp = scenarioAction({
  name: 'recoverApp',
  act: async (s) => {
    await checkpoint.restore(s);
  },
});
export const recordTrail = scenarioAction({
  name: 'recordTrail',
  act: async (s, actor: string, days: number) => {
    await trails(s).record(actor, { event: 'opened the app', person: actor });
    await Promise.resolve(privacyTimePasses.act(s, days * 86_400_000));
  },
});
export const followTrail = scenarioAction({
  name: 'followTrail',
  act: async (s, actor: string) => {
    s.probes.investigationTrail = await trails(s).follow(actor);
  },
});
export const lookForTrail = scenarioAction({
  name: 'lookForTrail',
  act: async (s, _who: string, subject: string) => {
    s.probes.investigationTrail = await trails(s).lookAsPerson(subject);
  },
});

const TRAIL_KINDS: readonly TrailReading['kind'][] = [
  'read',
  'expired',
  'nothing',
  'refused',
];

function isTrailReading(value: unknown): value is TrailReading {
  if (typeof value !== 'object' || value === null || !('kind' in value))
    return false;
  return TRAIL_KINDS.some((kind) => kind === value.kind);
}

function reading(s: ProductHarness): TrailReading | null {
  const value = s.probes.investigationTrail;
  return isTrailReading(value) ? value : null;
}

export const trailRead = (s: ProductHarness) => {
  const value = reading(s);
  return value?.kind === 'read' ? value.observations : null;
};

export const trailKind = (s: ProductHarness) => reading(s)?.kind ?? 'nothing';
export async function recoveredPersonalData(s: ProductHarness, actor: string) {
  const account = await signedInAccountOf(s, actor);
  return account === null ? null : await profileVisibleToPeople(s, account);
}

export async function recoveredAccountProfile(s: ProductHarness) {
  const accountId = s.probes.recoveryAccountId;
  if (typeof accountId !== 'string')
    throw new Error('Recovery account missing');
  return await profileVisibleToPeople(s, accountId);
}

export const trailPreservation = (s: ProductHarness, actor: string) =>
  trails(s).preservationObligation(actor);
export async function recoveredAccountUsable(s: ProductHarness) {
  const id = s.probes.recoveryAccountId;
  if (typeof id !== 'string') throw new Error('Recovery owner missing');
  const rows = await s.harness.serverSql.sqlClient.query(
    sql<{
      id: string;
    }>`SELECT id FROM auth_users WHERE id = ${id} AND deleted_at IS NULL`
  );
  return rows.length > 0;
}
