import { assert } from '@platform/assert-shared/singleton';

export type WriteKind = 'transaction' | 'urgent' | 'save' | 'bookkeeping';

export type WriteOrder = <T>(
  kind: WriteKind,
  run: () => Promise<T>
) => Promise<T>;

type Waiting = { readonly kind: WriteKind; readonly start: () => void };

export function createWriteOrder(): WriteOrder {
  const waiting: Waiting[] = [];
  let isTransactionRunning = false;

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

  return <T>(kind: WriteKind, run: () => Promise<T>): Promise<T> => {
    const asked = Promise.withResolvers<T>();
    waiting.push({
      kind,
      start: () =>
        asked.resolve(kind === 'transaction' ? runTransaction(run) : run()),
    });
    startWaiting();
    return asked.promise;
  };
}
