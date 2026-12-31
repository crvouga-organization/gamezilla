import { assert } from '@platform/assert-shared/singleton';
import type { WriteKind } from '@platform/sql-client-shared/write-order';

export type SqlLane =
  | 'read'
  | 'bookkeeping'
  | 'transaction'
  | 'foreground-transaction';

export type RunExclusive = <T>(
  fn: () => Promise<T>,
  lane?: SqlLane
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

export function laneOfSql(sqlText: string): SqlLane | undefined {
  if (isReadOnlySql(sqlText)) return 'read';
  return SYNC_BOOKKEEPING_RE.test(sqlText) ? 'bookkeeping' : undefined;
}

export const writeKindOf = (sqlText: string): WriteKind =>
  laneOfSql(sqlText) === undefined ? 'save' : 'bookkeeping';

export function canOvertake(
  incoming: SqlLane | undefined,
  ahead: SqlLane | undefined
): boolean {
  if (incoming === 'foreground-transaction')
    return (
      ahead === 'read' || ahead === 'bookkeeping' || ahead === 'transaction'
    );
  if (incoming === 'transaction')
    return ahead === 'read' || ahead === 'bookkeeping';
  return false;
}

type Job = {
  readonly lane: SqlLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function enqueue(waiting: Job[], job: Job): void {
  const mayPass = (ahead: Job): boolean =>
    canOvertake(job.lane, ahead.lane) && ahead.overtaken < MAX_OVERTAKES;
  const at = waiting.findLastIndex((ahead) => !mayPass(ahead)) + 1;
  for (const passed of waiting.slice(at)) passed.overtaken += 1;
  waiting.splice(at, 0, job);
}

export function createLaneQueue(): RunExclusive {
  const waiting: Job[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const runHead = (): Promise<void> => {
    const job = waiting.shift();
    assert.defined(job, 'every turn of the queue has a job');
    return job.run();
  };
  return <T>(fn: () => Promise<T>, lane?: SqlLane): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      enqueue(waiting, {
        lane,
        overtaken: 0,
        run: () => Promise.resolve().then(fn).then(resolve, reject),
      });
      tail = tail.then(runHead);
    });
}
