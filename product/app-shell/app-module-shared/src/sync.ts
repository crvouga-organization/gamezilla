import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export type OpenSqlClient = (args?: {
  readonly userId?: string;
  readonly databaseName?: string;
  readonly connections?: number;
  readonly expectedReads?: number;
  readonly hedgeOpenAfterMs?: number;
}) => Promise<SqlClient>;

export type EnvTime = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: () => string;
  readonly random: () => number;
  readonly seed: bigint;
};

export type ServerHttp = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type ChannelsCtx = {
  readonly actorId: string;
};

export function userTopic(actorId: string): Topic {
  return `user:${actorId}`;
}

export function isUserTopic(topic: Topic): boolean {
  return topic.startsWith('user:');
}

export function canSubscribeToTopic(topic: Topic, ctx: ChannelsCtx): boolean {
  return !isUserTopic(topic) || topic === userTopic(ctx.actorId);
}

export function defaultEntryChannel(
  _params: unknown,
  ctx: ChannelsCtx
): Topic[] {
  return [userTopic(ctx.actorId)];
}
