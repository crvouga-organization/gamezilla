import { assert } from '@platform/assert-shared/singleton';

export type WriteKind = 'transaction' | 'urgent' | 'save' | 'bookkeeping';

type TakeBack = () => boolean;

export type LetNextStart = () => TakeBack;

type Work<T> = (letGo: AbortSignal, letNextStart: LetNextStart) => Promise<T>;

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

function createTurns() {
  const waiting: Waiting[] = [];
  const running = new Set<WriteKind>();
  let started = 0;

  const startWaiting = (): void => {
    for (let left = waiting.length; left > 0; left -= 1) {
      const next = nextToStart(waiting, running);
      if (next === undefined) return;
      waiting.splice(waiting.indexOf(next), 1);
      started += 1;
      next.start();
    }
  };

  return {
    wait: (one: Waiting): void => {
      waiting.push(one);
      startWaiting();
    },
    refuseAll: (reason: Error): void => {
      for (const { refuse } of waiting.splice(0)) refuse(reason);
    },
    take: (kind: WriteKind) => {
      const isTransactionRunning = running.has(kind);
      assert.ok(
        !isTransactionRunning,
        'transactions of one kind run one at a time within a client'
      );
      running.add(kind);
      let isRunning = true;
      const end = (): void => {
        if (!isRunning) return;
        isRunning = false;
        running.delete(kind);
        startWaiting();
      };
      const letNextStart: LetNextStart = () => {
        const startedBefore = started;
        end();
        return () => {
          if (started !== startedBefore) return false;
          isRunning = true;
          running.add(kind);
          return true;
        };
      };
      return { end, letNextStart };
    },
  };
}

export function createWriteOrder(): WriteOrder {
  const turns = createTurns();
  let visit = new AbortController();

  const runTransaction = <T>(
    kind: 'transaction' | 'urgent',
    run: (letNextStart: LetNextStart) => Promise<T>
  ): Promise<T> => {
    const { end, letNextStart } = turns.take(kind);
    const work = run(letNextStart);
    work.then(end, end);
    return work;
  };

  const begin = <T>(kind: WriteKind, work: Work<T>, letGo: AbortSignal) => {
    if (kind === 'urgent')
      return runTransaction(kind, (letNextStart) => work(letGo, letNextStart));
    const run = () => work(letGo, () => () => true);
    return kind === 'transaction' ? runTransaction(kind, run) : run();
  };

  return {
    inOrder: <T>(kind: WriteKind, work: Work<T>): Promise<T> => {
      const { signal } = visit;
      const asked = Promise.withResolvers<T>();
      turns.wait({
        kind,
        start: () => asked.resolve(begin(kind, work, signal)),
        refuse: asked.reject,
      });
      return asked.promise;
    },
    letGo: (reason) => {
      visit.abort(reason);
      visit = new AbortController();
      turns.refuseAll(reason);
    },
  };
}
