import {
  decideInMutation,
  requireInMutation,
} from '@libs/permissions-shared-ts/mutation-permission';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { FRIENDS_FORBIDDEN } from './friends-mutation-codes';

export async function friendsActor(
  tx: MutationDb,
  env: MutationEnv
): Promise<string> {
  await requireInMutation({ tx, env }, PERMISSION.friendsUse);
  return env.actorId;
}

export function requireFriendsUseInSnapshot(
  permissions: MutationPermissionSnapshot,
  env: Pick<MutationEnv, 'actorId'>
): string {
  requireInMutationSnapshot(permissions, PERMISSION.friendsUse);
  return env.actorId;
}

type RequestPartArgs = {
  readonly key:
    | typeof PERMISSION.friendsCancelRequest
    | typeof PERMISSION.friendsAnswerRequest;
  readonly request: {
    readonly from_user_id: string;
    readonly to_user_id: string;
  };
  readonly refusal: string;
};

export function requireRequestPartInSnapshot(
  permissions: MutationPermissionSnapshot,
  args: RequestPartArgs
): void {
  const decision = decideInMutationSnapshot(permissions, args.key, {
    friendRequest: {
      fromUserId: args.request.from_user_id,
      toUserId: args.request.to_user_id,
    },
  });
  if (!decision.allowed) {
    throw new MutationError(FRIENDS_FORBIDDEN, args.refusal);
  }
}

export async function requireRequestPart(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RequestPartArgs
): Promise<void> {
  const decision = await decideInMutation(ctx, args.key, {
    friendRequest: {
      fromUserId: args.request.from_user_id,
      toUserId: args.request.to_user_id,
    },
  });
  if (!decision.allowed) {
    throw new MutationError(FRIENDS_FORBIDDEN, args.refusal);
  }
}
