import type { Clock } from '@platform/clock-shared/types';
import type { EventContract } from '@platform/observability-shared/event-contract';
import type { createEventOutbox } from '@platform/observability-shared/event-outbox';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ExternalEventHandler } from '@platform/sync-engine-results-shared/external-event';
import type { MutationExecutor } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultQueryRunner } from '@platform/sync-engine-results-shared/result-runner';
import type { MutationAuthorize } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { Hono } from 'hono';

export type SubServerCtx = {
  readonly getSqlClient: () => SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly authServer: AuthServerPort;
};

export type PubSubTopicCtx = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly db: SqlClient;
  readonly nowMs: number;
};

export type PubSubSessionRead = Pick<
  PubSubTopicCtx,
  'db' | 'deviceId' | 'nowMs'
> & { readonly hasBearer: boolean };

export type TopicFollowersCtx = {
  readonly db: SqlClient;
  readonly topics: readonly Topic[];
};

export type TopicFollowers = ReadonlyMap<Topic, readonly string[]>;

export type RoomGrantsCtx = {
  readonly db: SqlClient;
  readonly topic: string;
  readonly actor: {
    readonly memberId: string;
    readonly deviceId: string;
    readonly accountId: string | null;
  };
  readonly nowMs: number;
};

export type RoomAdmittedCtx = RoomGrantsCtx & {
  readonly grants: readonly string[];
};

export type SessionAdmissionCtx = {
  readonly db: SqlClient;
  readonly accountId: string | null;
  readonly deviceId: string;
  readonly nowMs: number;
  readonly synthetic?: boolean;
};

export type SubRouter = Hono;

type ExternalEventHandlerContext = {
  readonly sql: SqlClient;
  readonly now: () => number;
  readonly createId: CreateId;
};

export type ExternalEventHandlerDeclaration = {
  readonly prefix: string;
  readonly handler: (ctx: ExternalEventHandlerContext) => ExternalEventHandler;
};

export type SubServer = {
  readonly telemetryEvents?: readonly {
    readonly contract: EventContract;
    readonly outbox: ReturnType<typeof createEventOutbox>;
  }[];
  readonly name: string;
  readonly subs?: readonly SubServer[];
  readonly register?: () => void;
  readonly routes?: (ctx: SubServerCtx) => SubRouter;
  readonly registerOutbox?: (registry: OutboxConsumerRegistry) => void;
  readonly prefetchPubsubTopics?: (ctx: PubSubSessionRead) => void;
  readonly pubsubTopics?: (ctx: PubSubTopicCtx) => Promise<readonly Topic[]>;
  readonly topicFollowers?: (ctx: TopicFollowersCtx) => Promise<TopicFollowers>;
  readonly roomGrants?: (ctx: RoomGrantsCtx) => Promise<readonly string[]>;
  readonly roomAdmitted?: (ctx: RoomAdmittedCtx) => Promise<void>;
  readonly roomEnded?: (ctx: RoomGrantsCtx) => Promise<boolean>;
  readonly authorizeMutation?: MutationAuthorize;
  readonly queryRunners?: readonly ResultQueryRunner<unknown, unknown>[];
  readonly externalEventHandlers?: readonly ExternalEventHandlerDeclaration[];
  readonly mutationExecutors?: readonly MutationExecutor<unknown, unknown>[];
  readonly authorizeSession?: (ctx: SessionAdmissionCtx) => Promise<void>;
};

export function defineSubServer(server: SubServer): SubServer {
  return server;
}
