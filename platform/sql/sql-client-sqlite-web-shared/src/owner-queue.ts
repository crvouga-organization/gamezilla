export type OwnerLane =
  | 'read'
  | 'bookkeeping'
  | 'transaction'
  | 'foreground-transaction';

export type RunExclusive = <T>(
  fn: () => Promise<T>,
  lane?: OwnerLane
) => Promise<T>;

const MAX_OVERTAKES = 4;

const LEADING_SELECT_RE = /^\s*SELECT\b/i;
const LEADING_WITH_RE = /^\s*WITH\b/i;
const WRITE_KEYWORD_RE = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;
const SYNC_BOOKKEEPING_RE =
  /^\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+"?sync_engine_(?:scope_meta|query_snapshots|push_applied|optimistic_peer_rows|stopped_retries|staged_blobs|staged_blob_chunks|staged_mutation_blobs)"?\b/i;

function isReadOnlySql(sqlText: string): boolean {
  if (LEADING_SELECT_RE.test(sqlText)) return true;
  return LEADING_WITH_RE.test(sqlText) && !WRITE_KEYWORD_RE.test(sqlText);
}

export function laneOfSql(sqlText: string): OwnerLane | undefined {
  if (isReadOnlySql(sqlText)) return 'read';
  return SYNC_BOOKKEEPING_RE.test(sqlText) ? 'bookkeeping' : undefined;
}

type Job = {
  readonly lane: OwnerLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function canOvertake(
  incoming: OwnerLane | undefined,
  ahead: OwnerLane | undefined
): boolean {
  if (incoming === 'foreground-transaction') {
    return (
      ahead === 'read' || ahead === 'bookkeeping' || ahead === 'transaction'
    );
  }
  if (incoming === 'transaction') {
    return ahead === 'read' || ahead === 'bookkeeping';
  }
  return false;
}

function enqueue(waiting: Job[], job: Job): void {
  let at = waiting.length;
  if (job.lane === 'transaction' || job.lane === 'foreground-transaction') {
    for (const ahead of waiting.toReversed()) {
      if (
        !canOvertake(job.lane, ahead.lane) ||
        ahead.overtaken >= MAX_OVERTAKES
      ) {
        break;
      }
      ahead.overtaken += 1;
      at -= 1;
    }
  }
  waiting.splice(at, 0, job);
}

export function createOwnerQueue(): RunExclusive {
  const waiting: Job[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const runHead = (): Promise<void> | undefined => waiting.shift()?.run();
  return <T>(fn: () => Promise<T>, lane?: OwnerLane): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      enqueue(waiting, {
        lane,
        overtaken: 0,
        run: () => Promise.resolve().then(fn).then(resolve, reject),
      });
      tail = tail.then(runHead);
    });
}
