import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { mutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';

import { flattenSubs } from './flatten';
import type {
  ApplyRoomSeedGrantCtx,
  ExternalEventHandlerDeclaration,
  PubSubSessionRead,
  PubSubTopicCtx,
  RoomAdmittedCtx,
  RoomGrantsCtx,
  RoomSeedGrantCtx,
  SessionAdmissionCtx,
  SubRouter,
  SubServer,
  SubServerCtx,
  TopicFollowers,
  TopicFollowersCtx,
} from './server';

export type ComposedSubServers = {
  readonly telemetryEvents?: NonNullable<SubServer['telemetryEvents']>;
  readonly subNames: readonly string[];
  readonly routers: (ctx: SubServerCtx) => readonly SubRouter[];
  readonly outboxConsumers: OutboxConsumerRegistry;
  readonly prefetchPubsubTopics?: (ctx: PubSubSessionRead) => void;
  readonly pubsubTopics: (ctx: PubSubTopicCtx) => Promise<readonly Topic[]>;
  readonly topicFollowers: (ctx: TopicFollowersCtx) => Promise<TopicFollowers>;
  readonly roomGrants: (ctx: RoomGrantsCtx) => Promise<readonly string[]>;
  readonly roomAdmitted: (ctx: RoomAdmittedCtx) => Promise<void>;
  readonly roomEnded: (ctx: RoomGrantsCtx) => Promise<boolean>;
  readonly roomSeedGrant: (ctx: RoomSeedGrantCtx) => Promise<string | null>;
  readonly applyRoomSeedGrant: (ctx: ApplyRoomSeedGrantCtx) => Promise<boolean>;
  readonly authorizeMutation: MutationAuthorize;
  readonly queryRunners: ResultRunnerRegistry;
  readonly mutationExecutors: MutationExecutorRegistry;
  readonly externalEventHandlers: readonly ExternalEventHandlerDeclaration[];
  readonly authorizeSession: (ctx: SessionAdmissionCtx) => Promise<void>;
};

export function composeRoomGrants(
  servers: readonly SubServer[]
): (ctx: RoomGrantsCtx) => Promise<readonly string[]> {
  const subs = flattenSubs(servers, 'composeRoomGrants');
  return async (ctx) => {
    const granted = await Promise.all(
      subs.map(async (s) => (s.roomGrants ? await s.roomGrants(ctx) : []))
    );
    return [...new Set(granted.flat())].sort();
  };
}

export function composeRoomAdmitted(
  servers: readonly SubServer[]
): (ctx: RoomAdmittedCtx) => Promise<void> {
  const subs = flattenSubs(servers, 'composeRoomAdmitted');
  return async (ctx) => {
    await Promise.all(subs.map((s) => s.roomAdmitted?.(ctx)));
  };
}

function composeRoomEnded(
  servers: readonly SubServer[]
): (ctx: RoomGrantsCtx) => Promise<boolean> {
  const subs = flattenSubs(servers, 'composeRoomEnded');
  return async (ctx) => {
    const ended = await Promise.all(subs.map((s) => s.roomEnded?.(ctx)));
    return ended.includes(true);
  };
}

export function composeRoomSeedGrant(
  servers: readonly SubServer[]
): (ctx: RoomSeedGrantCtx) => Promise<string | null> {
  const subs = flattenSubs(servers, 'composeRoomSeedGrant');
  return async (ctx) => {
    for (const sub of subs) {
      if (sub.roomSeedGrant === undefined) continue;
      const grant = await sub.roomSeedGrant(ctx);
      if (grant !== null) return grant;
    }
    return null;
  };
}

export function composeApplyRoomSeedGrant(
  servers: readonly SubServer[]
): (ctx: ApplyRoomSeedGrantCtx) => Promise<boolean> {
  const subs = flattenSubs(servers, 'composeApplyRoomSeedGrant');
  return async (ctx) => {
    for (const sub of subs) {
      if (sub.applyRoomSeedGrant === undefined) continue;
      return await sub.applyRoomSeedGrant(ctx);
    }
    return true;
  };
}

export function composeSubServers(
  servers: readonly SubServer[]
): ComposedSubServers {
  const subs = flattenSubs(servers, 'composeSubServers');
  for (const server of subs) server.register?.();
  const outboxConsumers = new OutboxConsumerRegistry();
  for (const server of subs) server.registerOutbox?.(outboxConsumers);
  const prefetch = subs.flatMap((s) => s.prefetchPubsubTopics ?? []);
  return {
    telemetryEvents: subs.flatMap((server) => server.telemetryEvents ?? []),
    subNames: subs.map((s) => s.name),
    routers: (ctx) => subs.flatMap((s) => (s.routes ? [s.routes(ctx)] : [])),
    outboxConsumers,
    ...(prefetch.length === 0
      ? {}
      : {
          prefetchPubsubTopics(ctx: PubSubSessionRead) {
            for (const read of prefetch) read(ctx);
          },
        }),
    pubsubTopics: async (ctx) => {
      const granted = await Promise.all(
        subs.map(async (s) => (s.pubsubTopics ? await s.pubsubTopics(ctx) : []))
      );
      const shortestFirst = granted.toSorted((a, b) => a.length - b.length);
      return [...new Set(shortestFirst.flat())];
    },
    topicFollowers: async (ctx) => {
      const found = await Promise.all(
        subs.map(async (s) => [...((await s.topicFollowers?.(ctx)) ?? [])])
      );
      return new Map(found.flat());
    },
    roomGrants: composeRoomGrants(servers),
    roomAdmitted: composeRoomAdmitted(servers),
    roomEnded: composeRoomEnded(servers),
    roomSeedGrant: composeRoomSeedGrant(servers),
    applyRoomSeedGrant: composeApplyRoomSeedGrant(servers),
    queryRunners: resultRunnerRegistry(
      subs.flatMap((server) => server.queryRunners ?? [])
    ),
    externalEventHandlers: subs.flatMap(
      (server) => server.externalEventHandlers ?? []
    ),
    mutationExecutors: mutationExecutorRegistry(
      subs.flatMap((server) => server.mutationExecutors ?? [])
    ),
    authorizeMutation: async (ctx) => {
      for (const server of subs) await server.authorizeMutation?.(ctx);
    },
    authorizeSession: async (ctx) => {
      for (const server of subs) await server.authorizeSession?.(ctx);
    },
  };
}
