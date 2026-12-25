import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { SPACES_PRIVACY } from '@product/spaces-shared/account-privacy';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';
import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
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
