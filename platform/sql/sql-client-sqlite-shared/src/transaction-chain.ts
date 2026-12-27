export type TransactionChainLane = 'foreground' | 'background';

const MAX_OVERTAKES = 4;

type Job = {
  readonly lane: TransactionChainLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function canOvertake(
  incoming: TransactionChainLane | undefined,
  ahead: TransactionChainLane | undefined
): boolean {
  return incoming === 'foreground' && ahead !== 'foreground';
}

function enqueueJob(waiting: Job[], job: Job): void {
  let at = waiting.length;
  if (job.lane === 'foreground') {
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

export function createTransactionChain(): <T>(
  fn: () => Promise<T>,
  lane?: TransactionChainLane
) => Promise<T> {
  const waiting: Job[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const runHead = (): Promise<void> | undefined => waiting.shift()?.run();
  return <T>(fn: () => Promise<T>, lane?: TransactionChainLane): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      enqueueJob(waiting, {
        lane,
        overtaken: 0,
        run: () => Promise.resolve().then(fn).then(resolve, reject),
      });
      tail = tail.then(runHead);
    });
}
