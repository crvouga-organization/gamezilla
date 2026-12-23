import { SPACES_PRIVACY } from '@libs/spaces-shared-ts/account-privacy';
import { addSpaceUserMutation } from '@libs/spaces-shared-ts/add-space-user-mutation';
import { joinSpaceMutation } from '@libs/spaces-shared-ts/join-space-mutation';
import { leaveSpaceMutation } from '@libs/spaces-shared-ts/leave-space-mutation';
import { removeSpaceUserMutation } from '@libs/spaces-shared-ts/remove-space-user-mutation';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { SPACE_ID } from './space-people';

type Own = (ctx: MutationCtx) => Promise<unknown>;
type AboutPerson = (ctx: MutationCtx, person: string) => Promise<unknown>;

export type SpaceChanges = {
  readonly start: Own;
  readonly join: Own;
  readonly leave: Own;
  readonly remove: AboutPerson;
  readonly add: AboutPerson;
  readonly deleteAccount: Own;
};

const SPACE = { spaceId: SPACE_ID };

export const SPACE_CHANGES: SpaceChanges = {
  start: (ctx) => startSpaceMutation.run(ctx, SPACE),
  join: (ctx) => joinSpaceMutation.run(ctx, SPACE),
  leave: (ctx) => leaveSpaceMutation.run(ctx, SPACE),
  remove: (ctx, person) =>
    removeSpaceUserMutation.run(ctx, { ...SPACE, userId: person }),
  add: (ctx, person) =>
    addSpaceUserMutation.run(ctx, { ...SPACE, userId: person }),
  deleteAccount: (ctx) => SPACES_PRIVACY.withdraw(ctx),
};
