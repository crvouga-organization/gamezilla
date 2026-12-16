export type OwnerLane = 'read' | 'transaction';

export type RunExclusive = <T>(
  fn: () => Promise<T>,
  lane?: OwnerLane
) => Promise<T>;

export const MAX_READ_OVERTAKES = 4;

const LEADING_SELECT_RE = /^\s*SELECT\b/i;
const LEADING_WITH_RE = /^\s*WITH\b/i;
const WRITE_KEYWORD_RE = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

export function isReadOnlySql(sqlText: string): boolean {
  if (LEADING_SELECT_RE.test(sqlText)) return true;
  return LEADING_WITH_RE.test(sqlText) && !WRITE_KEYWORD_RE.test(sqlText);
}

export function readLaneOfSql(sqlText: string): OwnerLane | undefined {
  return isReadOnlySql(sqlText) ? 'read' : undefined;
}

type Job = {
  readonly lane: OwnerLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function enqueue(waiting: Job[], job: Job): void {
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
