import { assert } from '@platform/assert-shared/singleton';

export type WriteKind = 'transaction' | 'urgent' | 'save' | 'bookkeeping';

type Work<T> = (letGo: AbortSignal, letNextStart: () => void) => Promise<T>;

export type WriteOrder = {
  readonly inOrder: <T>(kind: WriteKind, work: Work<T>) => Promise<T>;
  readonly letGo: (reason: Error) => void;
};

type Waiting = {
  readonly kind: WriteKind;
  readonly start: () => void;
  readonly refuse: (reason: Error) => void;
};

function nextToStart(
  waiting: readonly Waiting[],
  running: ReadonlySet<WriteKind>
): Waiting | undefined {
  if (running.has('urgent')) return undefined;
  const save = waiting.findIndex(({ kind }) => kind === 'save');
  const aheadOfSaves = save === -1 ? waiting : waiting.slice(0, save);
  const urgent = aheadOfSaves.find(({ kind }) => kind === 'urgent');
  return urgent ?? (running.has('transaction') ? undefined : waiting[0]);
}

export function createWriteOrder(): WriteOrder {
  const waiting: Waiting[] = [];
  const running = new Set<WriteKind>();
  let visit = new AbortController();

  const startWaiting = (): void => {
    for (let left = waiting.length; left > 0; left -= 1) {
      const next = nextToStart(waiting, running);
      if (next === undefined) return;
      waiting.splice(waiting.indexOf(next), 1);
      next.start();
    }
  };

  const runTransaction = <T>(
    kind: 'transaction' | 'urgent',
    run: (letNextStart: () => void) => Promise<T>
  ): Promise<T> => {
    const isTransactionRunning = running.has(kind);
    assert.ok(
      !isTransactionRunning,
      'transactions of one kind run one at a time within a client'
    );
    running.add(kind);
    let isRunning = true;
    const letNextStart = (): void => {
      if (!isRunning) return;
      isRunning = false;
      running.delete(kind);
      startWaiting();
    };
    const work = run(letNextStart);
    work.then(letNextStart, letNextStart);
    return work;
  };

  const begin = <T>(kind: WriteKind, work: Work<T>, letGo: AbortSignal) => {
    if (kind === 'urgent')
      return runTransaction(kind, (letNextStart) => work(letGo, letNextStart));
    const run = () => work(letGo, () => undefined);
    return kind === 'transaction' ? runTransaction(kind, run) : run();
  };

  return {
    inOrder: <T>(kind: WriteKind, work: Work<T>): Promise<T> => {
      const { signal } = visit;
      const asked = Promise.withResolvers<T>();
      waiting.push({
        kind,
        start: () => asked.resolve(begin(kind, work, signal)),
        refuse: asked.reject,
      });
      startWaiting();
      return asked.promise;
    },
    letGo: (reason) => {
      visit.abort(reason);
      visit = new AbortController();
      for (const { refuse } of waiting.splice(0)) refuse(reason);
    },
  };
}
