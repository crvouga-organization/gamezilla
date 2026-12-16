export type NativeSqlLane = 'read' | 'transaction';

export type RunExclusive = <T>(
  fn: () => Promise<T>,
  lane?: NativeSqlLane
) => Promise<T>;

const MAX_READ_OVERTAKES = 4;
const LEADING_SELECT_RE = /^\s*SELECT\b/i;
const LEADING_WITH_RE = /^\s*WITH\b/i;
const WRITE_KEYWORD_RE = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

export function readLaneOfSql(sqlText: string): NativeSqlLane | undefined {
  if (LEADING_SELECT_RE.test(sqlText)) return 'read';
  return LEADING_WITH_RE.test(sqlText) && !WRITE_KEYWORD_RE.test(sqlText)
    ? 'read'
    : undefined;
}

type QueueJob = {
  readonly lane: NativeSqlLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function enqueueJob(waiting: QueueJob[], job: QueueJob): void {
  let at = waiting.length;
  if (job.lane === 'transaction') {
    for (const ahead of waiting.toReversed()) {
      if (ahead.lane !== 'read' || ahead.overtaken >= MAX_READ_OVERTAKES) break;
      ahead.overtaken += 1;
      at -= 1;
    }
  }
  waiting.splice(at, 0, job);
}

export function createNativeSqlQueue(): RunExclusive {
  const waiting: QueueJob[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const runHead = (): Promise<void> | undefined => waiting.shift()?.run();
  return <T>(fn: () => Promise<T>, lane?: NativeSqlLane): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      enqueueJob(waiting, {
        lane,
        overtaken: 0,
        run: () => Promise.resolve().then(fn).then(resolve, reject),
      });
      tail = tail.then(runHead);
    });
}
