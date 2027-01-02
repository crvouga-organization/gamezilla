export const SYNC_PROTOCOL_VERSION = 4 as const;

export const MAX_MUTATIONS_BATCH = 64;

export const MAX_MUTATIONS_BODY_BYTES = MAX_MUTATIONS_BATCH * 16 * 1024;

export const WITHDRAWAL_PATH = '/withdraw/mutations';

export const MAX_FANOUT_ROWS = 64;

export const MAX_FANOUT_BYTES = 32 * 1024;

export const MAX_QUERY_BATCH = 64;

export const MAX_QUERY_BODY_BYTES = MAX_QUERY_BATCH * 4 * 1024;

export const PAYLOAD_TOO_LARGE = 'payload_too_large';

export const MAX_RESULT_BYTES = 256 * 1024;

export const MAX_RETAINED_RESULT_SCOPES = 128;

export const MAX_RETAINED_RESULT_BYTES = 4 * 1024 * 1024;

export type QueryRow = Record<string, unknown>;

export type QueryRequestItem = {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly supportsRetryableErrors?: boolean;
  readonly lastHash?: string | undefined;
  readonly stamp?: string | undefined;
  readonly bookmark?: string | undefined;
  readonly checkpoint?: string | undefined;
  readonly version?: number | undefined;
  readonly period?: string | undefined;
};

export type ResultSnapshotWire = {
  readonly value: unknown;
  readonly sources: readonly string[];
  readonly sourceAsOf: string | null;
  readonly period: string | null;
};

export type SnapshotPosition = {
  readonly topic: string;
  readonly number: string;
};

type EntitySnapshotResponse = {
  readonly snapshotPosition?: SnapshotPosition;
  readonly status: 'ok';
  readonly checkpoint: string;
  readonly hash: string;
  readonly stamp?: string;
  readonly bookmark?: string;
  readonly tables: Readonly<Record<string, readonly QueryRow[]>>;
};

type ResultSnapshotResponse = {
  readonly status: 'ok';
  readonly checkpoint: string;
  readonly hash: string;
  readonly result: ResultSnapshotWire;
};

export type QueryResponse =
  | EntitySnapshotResponse
  | ResultSnapshotResponse
  | { readonly status: 'unsupported'; readonly supportedVersion: number }
  | {
      readonly status: 'retry_later';
      readonly code: string;
      readonly retryAfterMs: number;
    }
  | { readonly status: 'not_modified'; readonly stamp?: string }
  | { readonly status: 'denied' };

export type MutationRequestItem = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly clientId: string;
  readonly queueId?: string;
  readonly seq: number;
  readonly createdAt: string;
  readonly originTraceparent: string | null;
  readonly correlation?: {
    readonly sessionId: string;
    readonly buildSha: string;
  };
};

export type MutationBatchRequest = {
  readonly mutations: readonly MutationRequestItem[];
};

export type MutationVerdict =
  | { readonly mutationId: string; readonly status: 'applied' }
  | {
      readonly mutationId: string;
      readonly status: 'rejected';
      readonly code: string;
      readonly message: string;
      readonly meta?: Readonly<Record<string, unknown>>;
    };

export type MutationBatchResponse = {
  readonly ok: true;
  readonly serverTimeMs: number;
  readonly verdicts: MutationVerdict[];
  readonly ackSeq: number;
  readonly topicPushSeqs?: Readonly<Record<string, string>>;
  readonly repeated?: true;
};

export type AuthErrorBody = {
  readonly error: 'auth';
  readonly reason: 'expired' | 'revoked' | 'upgrade_required';
  readonly message?: string;
};

export type PushMessage = {
  readonly pushSeq: string;
  readonly coversFromPushSeq?: string;
  readonly optimistic?: true;
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly checkpoint?: string;
};

export const SYNC_PROTOCOL_HEADER = 'x-sync-protocol';

export const SYNC_PROTOCOL_PARAM = 'syncProtocol';

export function versionedContract(name: string): boolean {
  return /^.+@v[1-9][0-9]*$/.test(name);
}

export function contractBatchKey(
  kind: 'queries' | 'mutations',
  rows: readonly { readonly name: string }[]
) {
  return rows.some(({ name }) => versionedContract(name))
    ? kind === 'queries'
      ? 'lookups'
      : 'commands'
    : kind;
}
