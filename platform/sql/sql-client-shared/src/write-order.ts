import { assert } from '@platform/assert-shared/singleton';

export type WriteKind = 'transaction' | 'urgent' | 'save' | 'bookkeeping';

export type WriteOrder = {
  readonly inOrder: <T>(
    kind: WriteKind,
    run: (letGo: AbortSignal) => Promise<T>
  ) => Promise<T>;
  readonly letGo: (reason: Error) => void;
};

type Waiting = {
  readonly kind: WriteKind;
  readonly start: () => void;
  readonly refuse: (reason: Error) => void;
};

export function createWriteOrder(): WriteOrder {
  const waiting: Waiting[] = [];
  let isTransactionRunning = false;
  let visit = new AbortController();

  const nextToStart = (): Waiting | undefined => {
    const save = waiting.findIndex(({ kind }) => kind === 'save');
    const aheadOfSaves = save === -1 ? waiting : waiting.slice(0, save);
    const urgent = aheadOfSaves.find(({ kind }) => kind === 'urgent');
    return urgent ?? (isTransactionRunning ? undefined : waiting[0]);
  };

  const startWaiting = (): void => {
    for (let left = waiting.length; left > 0; left -= 1) {
      const next = nextToStart();
      if (next === undefined) return;
      waiting.splice(waiting.indexOf(next), 1);
      next.start();
    }
  };

  const runTransaction = <T>(run: () => Promise<T>): Promise<T> => {
    assert.ok(
      !isTransactionRunning,
      'background transactions of one client run one at a time'
    );
    isTransactionRunning = true;
    const work = run();
    const end = (): void => {
      isTransactionRunning = false;
      startWaiting();
    };
    work.then(end, end);
    return work;
  };

  return {
    inOrder: <T>(
      kind: WriteKind,
      run: (letGo: AbortSignal) => Promise<T>
    ): Promise<T> => {
      const { signal } = visit;
      const asked = Promise.withResolvers<T>();
      const start = (): Promise<T> => run(signal);
      waiting.push({
        kind,
        start: () =>
          asked.resolve(
            kind === 'transaction' ? runTransaction(start) : start()
          ),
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
