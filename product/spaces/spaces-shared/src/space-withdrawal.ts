import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';

const membershipMessages = createMessageNamespace('space', 'membership');

function isSeating(
  value: unknown
): value is { id: string; spaceId: string; memberId: string } {
  return (
    isPlainRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['spaceId'] === 'string' &&
    typeof value['memberId'] === 'string'
  );
}

export const spaceRoomFounded = membershipMessages('founded', isSeating);

export const spaceRoomJoined = membershipMessages('joined', isSeating);

export const spaceRoomMembershipChanged = membershipMessages(
  'changed',
  (
    value
  ): value is {
    id: string;
    spaceId: string;
    memberId: string;
    change: 'joined' | 'left' | 'stopped' | 'ended';
    by?: string;
  } =>
    isPlainRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['spaceId'] === 'string' &&
    typeof value['memberId'] === 'string' &&
    ['joined', 'left', 'stopped', 'ended'].includes(String(value['change'])) &&
    (value['by'] === undefined || typeof value['by'] === 'string')
);

type MembershipChange = Omit<
  Parameters<typeof spaceRoomMembershipChanged>[0],
  'id'
>;

async function sendMembershipChange(
  ctx: MutationCtx,
  change: MembershipChange,
  eventId?: string
): Promise<string> {
  const id = eventId ?? ctx.env.createId();
  if (ctx.env.serverNow === undefined) return id;
  await new Outbox(ctx).send({
    id,
    message: spaceRoomMembershipChanged({ id, ...change }),
  });
  return id;
}

async function sendJoin(
  ctx: MutationCtx,
  spaceId: string,
  memberId: string,
  eventId?: string
): Promise<string> {
  const id = eventId ?? ctx.env.createId();
  if (ctx.env.serverNow === undefined) return id;
  await new Outbox(ctx).send({
    id,
    message: spaceRoomJoined({ id, spaceId, memberId }),
  });
  return id;
}

export async function foundSpaceRoom(
  ctx: MutationCtx,
  spaceId: string,
  memberId: string
): Promise<void> {
  if (ctx.env.serverNow === undefined) return;
  const id = ctx.env.createId();
  await new Outbox(ctx).send({
    id,
    message: spaceRoomFounded({ id, spaceId, memberId }),
  });
}

export function announceSpaceRoomMembership(
  ctx: MutationCtx,
  input: {
    readonly id?: string;
    readonly spaceId: string;
    readonly change: 'joined' | 'left' | 'stopped';
    readonly memberId: string;
  }
): Promise<string> {
  return input.change === 'joined'
    ? sendJoin(ctx, input.spaceId, input.memberId, input.id)
    : sendMembershipChange(
        ctx,
        {
          spaceId: input.spaceId,
          change: input.change,
          memberId: input.memberId,
        },
        input.id
      );
}

export function changeSpaceRoomMembership(
  ctx: MutationCtx,
  spaceId: string,
  change: 'joined' | 'left' | 'stopped',
  memberId: string
): Promise<string> {
  return announceSpaceRoomMembership(ctx, { spaceId, change, memberId });
}

export function removeSpaceRoomMember(
  ctx: MutationCtx,
  spaceId: string,
  memberId: string,
  by: string
): Promise<string> {
  return sendMembershipChange(ctx, { spaceId, change: 'left', memberId, by });
}
