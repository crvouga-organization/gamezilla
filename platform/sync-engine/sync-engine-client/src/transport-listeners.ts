import { checkpointTimeMs } from '@platform/sync-engine-shared/commit-checkpoint';
import type { SyncQueryResponse } from '@platform/sync-engine-wire-client/query-wire-response';
import type { ResolvedLocalSyncEngineOptions } from './framework-options';
import type { MutationUploadRow } from './mutation-upload-queue';

const WORTH_CORRECTING_MS = 250;
const LARGEST_CREDIBLE_ERROR_MS = 7 * 24 * 60 * 60 * 1000;

function queryReplyTimeMs(
  responses: readonly SyncQueryResponse[]
): number | null {
  const times = responses.flatMap((response) => {
    const at =
      response.status === 'ok' ? checkpointTimeMs(response.checkpoint) : null;
    return at === null ? [] : [at];
  });
  return times.length === 0 ? null : Math.max(...times);
}

function uploadReplyTimeMs(reply: unknown): number | null {
  if (typeof reply !== 'object' || reply === null) return null;
  const at: unknown = Reflect.get(reply, 'serverTimeMs');
  return typeof at === 'number' && Number.isFinite(at) ? at : null;
}

export function createServerClock(args: {
  readonly now: () => number;
  readonly learned: (serverAheadMs: number) => void;
}) {
  let estimateMs = 0;
  let toldMs = 0;

  const heard = (sentAtMs: number, serverMs: number): void => {
    const least = serverMs - args.now();
    const most = serverMs - sentAtMs;
    if (least > most) return;
    const bounded = Math.min(most, Math.max(least, estimateMs));
    if (Math.abs(bounded) > LARGEST_CREDIBLE_ERROR_MS) return;
    estimateMs = bounded;
    if (Math.abs(estimateMs - toldMs) >= WORTH_CORRECTING_MS)
      toldMs = Math.round(estimateMs);
    args.learned(toldMs);
  };

  const listening =
    <Asked, Reply>(
      ask: (asked: Asked) => Promise<Reply>,
      replyTimeMs: (reply: Reply) => number | null
    ) =>
    async (asked: Asked): Promise<Reply> => {
      const sentAtMs = args.now();
      const reply = await ask(asked);
      const serverMs = replyTimeMs(reply);
      if (serverMs !== null) heard(sentAtMs, serverMs);
      return reply;
    };

  return {
    queries: <Asked>(
      ask: (asked: Asked) => Promise<readonly SyncQueryResponse[]>
    ) => listening(ask, queryReplyTimeMs),
    uploads: <Asked>(ask: (asked: Asked) => Promise<unknown>) =>
      listening(ask, uploadReplyTimeMs),
  };
}

export function hearingServerTime(
  options: ResolvedLocalSyncEngineOptions,
  tell: (known: { readonly serverAheadMs: number }) => void
): ResolvedLocalSyncEngineOptions {
  const serverClock = createServerClock({
    now: options.now,
    learned: (serverAheadMs) => tell({ serverAheadMs }),
  });
  return {
    ...options,
    postQueries: serverClock.queries(options.postQueries),
    postMutations: serverClock.uploads(options.postMutations),
  };
}

type PostBatch = (mutations: readonly MutationUploadRow[]) => Promise<unknown>;

export function interruptedOnFailure(
  post: PostBatch,
  failures: {
    readonly isOnline: () => boolean;
    readonly markInterrupted: (mutationIds: readonly string[]) => Promise<void>;
  }
): PostBatch {
  return async (rows) => {
    try {
      return await post(rows);
    } catch (error) {
      if (failures.isOnline())
        await failures.markInterrupted(rows.map((row) => row.id));
      throw error;
    }
  };
}
