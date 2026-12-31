import { deferredModule } from '@platform/async-client/deferred-component';
import { useClock } from '@platform/clock-client/solid';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
import {
  useMyAccountId,
  useMyDeviceId,
} from '@product/auth-client/use-current-user';
import { useCan, useLimitDecision } from '@product/permissions-client/use-can';
import {
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import {
  resolveSpaceMemberId,
  spaceOpenSessionEntityId,
  spaceUserEntityId,
} from '@product/spaces-shared/participation-ids';
import { untrack } from 'solid-js';
import { useHostingInvite } from './hosting-invite';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceAdmissionsInFlight } from './space-admissions-in-flight';
import { useHostedSpaceCount } from './use-hosted-space-count';

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);

export const preloadStartSpaceMutation = START_SPACE_MUTATION.load;

export type StartSpaceResult =
  | { readonly kind: 'created'; readonly spaceId: string }
  | { readonly kind: 'limited'; readonly decision: Decision };

function denialOf(meta: unknown): Decision | null {
  if (typeof meta !== 'object' || meta === null || !('decision' in meta))
    return null;
  return isDecision(meta.decision) ? meta.decision : null;
}

async function insertLocalSoloSpace(args: {
  readonly db: ReturnType<typeof useSyncEngine>['db'];
  readonly spaceId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly now: string;
}): Promise<void> {
  const actorMemberId = resolveSpaceMemberId(args.accountId);
  await args.db.transaction(async (tx) => {
    await tx.run(sql`
      INSERT INTO spaces (
        id, host_id, host_member_id, host_account_id, visibility, discoverable,
        created_at, updated_at, stopped_at, ended_at, hosting_limit_reached
      )
      VALUES (
        ${args.spaceId}, ${args.deviceId}, ${actorMemberId}, ${args.accountId},
        ${'public'}, ${false}, ${args.now}, ${args.now}, ${null}, ${null}, ${false}
      )
      ON CONFLICT (id) DO NOTHING
    `);
    await tx.run(sql`
      INSERT INTO spaces_users (
        id, space_id, user_id, created_at, updated_at, created_by_account_id,
        joined, participation_revision, deleted_at
      )
      VALUES (
        ${spaceUserEntityId(args.spaceId, actorMemberId)}, ${args.spaceId},
        ${actorMemberId}, ${args.now}, ${args.now}, ${args.accountId},
        ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        joined = ${true},
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        created_by_account_id = excluded.created_by_account_id
    `);
    await tx.run(sql`
      INSERT INTO spaces_open_sessions (
        id, space_id, device_id, opened_at, join_announced,
        participation_revision, deleted_at
      )
      VALUES (
        ${spaceOpenSessionEntityId(args.deviceId, args.spaceId)}, ${args.spaceId},
        ${args.deviceId}, ${args.now}, ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        opened_at = excluded.opened_at,
        join_announced = ${true},
        participation_revision = ${0},
        space_id = excluded.space_id,
        device_id = excluded.device_id
    `);
  });
}

export function useStartSpace(): () => Promise<StartSpaceResult> {
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const clock = useClock();
  const createId = useCreateId();
  const hasAccount = useCan(PERMISSION.friendsUse);
  const accountId = useMyAccountId();
  const deviceId = useMyDeviceId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const admissions = useSpaceAdmissionsInFlight();
  const hosted = useHostedSpaceCount();
  const invite = useHostingInvite();
  const limit = useLimitDecision(LIMIT.hostedSpaces, hosted.count);

  return async () => {
    const known = limit();
    if (!known.allowed) {
      invite.offer(known);
      return { kind: 'limited', decision: known };
    }
    const spaceId = createId();
    const signedInAccount = untrack(accountId);
    const localDevice = untrack(deviceId);
    if (
      localSoloSpaces !== null &&
      untrack(hasAccount) &&
      signedInAccount !== null &&
      localDevice.length > 0
    ) {
      await localSoloSpaces.register(spaceId, signedInAccount);
      await insertLocalSoloSpace({
        db: engine.db,
        spaceId,
        accountId: signedInAccount,
        deviceId: localDevice,
        now: new Date(clock.now()).toISOString(),
      });
      admissions?.recordLocalStart(spaceId);
      return { kind: 'created', spaceId };
    }
    const { startSpaceMutation } = await START_SPACE_MUTATION.load();
    const result = await mutationClient.mutate(startSpaceMutation, {
      spaceId,
    });
    if (result.ok) {
      admissions?.recordStart(spaceId, result.mutationId);
      return { kind: 'created', spaceId };
    }
    const decision = denialOf(result.failures[0]?.meta);
    if (decision !== null && !decision.allowed) {
      invite.offer(decision);
      return { kind: 'limited', decision };
    }
    throw new Error(result.failures[0]?.message);
  };
}
