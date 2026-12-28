import { assert } from '@platform/assert-shared/singleton';

type Work<T> = () => Promise<T>;
type RepeatableWork<T> = (letGo: AbortSignal) => Promise<T>;

export type StatementOrder = {
  readonly mayBeOvertaken?: boolean;
  readonly readyAfter?: Promise<unknown>;
};

export type WriteOrder = {
  readonly transaction: <T>(work: RepeatableWork<T>) => Promise<T>;
  readonly statement: <T>(work: Work<T>, order?: StatementOrder) => Promise<T>;
  readonly urgent: <T>(work: Work<T>) => Promise<T>;
  readonly abandonWaiting: (reason: Error) => void;
};

const ignore = (): void => undefined;

function createLine() {
  let last: Promise<void> | null = null;
  return {
    last: () => last,
    join: (done: Promise<void>): void => {
      last = done;
      void done.then(() => {
        if (last === done) last = null;
      });
    },
    leave: (): void => {
      last = null;
    },
  };
}

export function createWriteOrder(): WriteOrder {
  const writes = createLine();
  const statements = createLine();
  const waiting = new Set<PromiseWithResolvers<void>>();
  let visit = new AbortController();

  function after<T>(earlier: Promise<void> | null, work: Work<T>): Promise<T> {
    if (earlier === null) return work();
    const turn = Promise.withResolvers<void>();
    waiting.add(turn);
    void earlier.then(() => {
      waiting.delete(turn);
      turn.resolve();
    });
    return turn.promise.then(work);
  }

  return {
    transaction: (work) => {
      const { signal } = visit;
      const answer = after(writes.last(), () => work(signal));
      writes.join(answer.then(ignore, ignore));
      return answer;
    },
    statement: (work, { mayBeOvertaken = false, readyAfter } = {}) => {
      const earlier =
        readyAfter === undefined
          ? writes.last()
          : Promise.allSettled([writes.last(), readyAfter]).then(ignore);
      const answer = after(earlier, work);
      if (earlier === null) return answer;
      const started = earlier.then(ignore);
      writes.join(started);
      if (!mayBeOvertaken) statements.join(started);
      return answer;
    },
    urgent: (work) => after(statements.last(), work),
    abandonWaiting: (reason) => {
      assert.instanceOf(reason, Error, 'waiting writes need a reason to stop');
      writes.leave();
      statements.leave();
      for (const turn of waiting) turn.reject(reason);
      waiting.clear();
      visit.abort(reason);
      visit = new AbortController();
    },
  };
}
