import { assert } from '@platform/assert-shared/singleton';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { StandardSchemaV1 } from '@standard-schema/spec';

export type MutationDb = Pick<SqlClient, 'query' | 'run'>;

export type MutationEnv = {
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly synthetic?: boolean;
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
  readonly now: () => Date;
  readonly createId: () => string;
  readonly serverNow?: () => Date;
  readonly coalescedLocalWrite?: boolean;
  readonly authenticatedAtMs?: number;
  readonly contentRules?: ContentRules;
  readonly shareSoon?: () => void;
};

export type ContentRules = {
  checkWrite(kind: string, text: string): { readonly allowed: boolean };
};

export type MutationCtx = {
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly prepared?: unknown;
};

export class MutationError extends Error {
  readonly code: string;
  readonly meta: Record<string, unknown> | undefined;

  constructor(code: string, message: string, meta?: Record<string, unknown>) {
    assert.nonEmptyString(code, 'mutation error code must be non-empty');
    assert.string(message, 'mutation error message must be a string');
    super(message);
    this.name = 'MutationError';
    this.code = code;
    this.meta = meta;
  }
}

export type MutationFailure = {
  readonly rule: string;
  readonly code: string;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
};

export type MutateResult =
  | { readonly ok: true; readonly mutationId: string }
  | { readonly ok: false; readonly failures: readonly MutationFailure[] };

type MutationRun<A> = {
  bivarianceHack(ctx: MutationCtx, args: A): Promise<void>;
}['bivarianceHack'];

export type MutationReadAheadAuth = {
  readonly prepared?: unknown;
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

export type TopicPrefetchRow = {
  readonly table: string;
  readonly row: Readonly<Record<string, unknown>>;
  readonly dependsOnTables?: readonly string[];
  readonly match?: (row: Readonly<Record<string, unknown>>) => boolean;
};

type MutationReadAhead<A> = {
  bivarianceHack(
    tx: MutationDb,
    args: A,
    auth?: MutationReadAheadAuth,
    serverNow?: () => number
  ): void;
}['bivarianceHack'];

type MutationPrefetchTopics<A> = {
  bivarianceHack(
    args: A,
    auth: MutationReadAheadAuth
  ): readonly TopicPrefetchRow[];
}['bivarianceHack'];

type MutationPrepare<A> = {
  bivarianceHack(ctx: MutationCtx, args: A): Promise<unknown>;
}['bivarianceHack'];

type WaitsFor<A> = {
  bivarianceHack(args: A): number;
}['bivarianceHack'];

type JoinChanges<A> = {
  bivarianceHack(waiting: A, next: A, elapsedMs: number): A | null;
}['bivarianceHack'];

export type ForgottenRows = Readonly<Record<string, readonly string[]>>;

type ForgetJoined<A> = {
  bivarianceHack(ctx: MutationCtx, waiting: A, next: A): Promise<ForgottenRows>;
}['bivarianceHack'];

export type SkippableChange = {
  readonly name: string;
  readonly args: string;
};

export type WaitingChange = SkippableChange & {
  readonly id: string;
  readonly createdAt: string;
};

type MaySkipChange<A> = {
  bivarianceHack(earlier: SkippableChange, waiting: A, next: A): boolean;
}['bivarianceHack'];

type AbsorbWaiting<A> = {
  bivarianceHack(earlier: WaitingChange, next: A): A | null;
}['bivarianceHack'];

export type SharedLater<A> = {
  readonly waitsMs: WaitsFor<A>;
  readonly takesIn?: {
    readonly join: JoinChanges<A>;
    readonly forget: ForgetJoined<A>;
    readonly maySkip?: MaySkipChange<A>;
  };
  readonly absorbs?: AbsorbWaiting<A>;
};

export type ServerMutationAction = {
  readonly kind: 'open_url';
  readonly lifetimeMs: number;
  readonly audience: 'device' | 'account';
};

type MutationContract<A> = {
  readonly name: string;
  readonly args: StandardSchemaV1<unknown, A>;
  readonly constraintErrors?: Readonly<
    Record<string, { readonly code: string; readonly message: string }>
  >;
  readonly pendingUx?: 'instant' | 'local' | 'pending';
  readonly retainRowsOnRejection?: boolean;
  readonly contentRulesTime?: 'created' | 'replayed';
  readonly requiresOnline?: boolean;
  readonly startedByApp?: boolean;
  readonly concerns?: 'owner';
  readonly sharedLater?: SharedLater<A>;
  readonly readAhead?: MutationReadAhead<A>;
  readonly prefetchTopics?: MutationPrefetchTopics<A>;
  readonly prepare?: MutationPrepare<A>;
  readonly prepareRequiresRooms?: boolean;
  readonly sealsAtWrite?: boolean;
};

export type Mutation<A> =
  | ReplicatedMutationInput<A>
  | ServerMutation<string, A, unknown>;

export type MutationRegistry = Readonly<Record<string, Mutation<unknown>>>;

export type MutationAuthorizeCtx = {
  readonly name: string;
  readonly args: unknown;
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly serverNow: () => Date;
};

export type MutationAuthorize = (ctx: MutationAuthorizeCtx) => Promise<void>;

type ServerMutationSerializeBy<A> = {
  bivarianceHack(args: A): string;
}['bivarianceHack'];

export type ServerMutationInput<N extends string, A, R> = {
  readonly name: N;
  readonly execution: 'server';
  readonly args: StandardSchemaV1<unknown, A>;
  readonly result: StandardSchemaV1<unknown, R>;
  readonly action?: {
    readonly kind: 'open_url';
    readonly lifetimeMs: number;
    readonly audience?: 'device' | 'account';
  };
  readonly requiresOnline?: boolean;
  readonly serializeBy?: ServerMutationSerializeBy<A>;
  readonly expiresAfterMs?: number;
  readonly run?: never;
  readonly pendingUx?: never;
  readonly constraintErrors?: never;
  readonly contentRulesTime?: never;
  readonly concerns?: never;
  readonly sharedLater?: never;
};

export type ServerMutation<N extends string, A, R> = MutationContract<A> & {
  readonly run?: never;
  readonly name: N;
  readonly execution: 'server';
  readonly result: StandardSchemaV1<unknown, R>;
  readonly action?: ServerMutationAction;
  readonly serializeBy?: ServerMutationSerializeBy<A>;
  readonly expiresAfterMs: number;
};

export type ReplicatedMutationInput<A> = MutationContract<A> & {
  readonly run: MutationRun<A>;
  readonly execution?: 'replicated';
  readonly withdrawal?: true;
};

export type AnyServerMutation = ServerMutation<string, unknown, unknown>;

export function isServerMutation(
  mutation: Mutation<unknown>
): mutation is AnyServerMutation {
  return mutation.execution === 'server';
}

export type MutationArgs<D> = D extends Mutation<infer A> ? A : never;

export type MutationResult<D> =
  D extends ServerMutation<string, unknown, infer R> ? R : never;
