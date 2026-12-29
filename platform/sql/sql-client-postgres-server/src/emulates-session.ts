import { AsyncLocalStorage } from 'node:async_hooks';
import type { Database } from 'emulates/postgres';

type Session = {
  readonly assertIdle: () => void;
  readonly acquire: () => Promise<() => void>;
  readonly run: <T>(operation: () => Promise<T> | T) => Promise<T>;
  readonly statement: <T>(execute: () => T) => T | Promise<T>;
};

type Hold = object;

const sessions = new WeakMap<Database, Session>();
const holding = new AsyncLocalStorage<Hold>();

export function emulatesSession(db: Database): Session {
  const existing = sessions.get(db);
  if (existing !== undefined) return existing;
  let available = Promise.resolve();
  let pending = 0;
  let held: Hold | null = null;
  const lock = async (): Promise<{ hold: Hold; release: () => void }> => {
    pending++;
    const previous = available;
    let resolve: () => void = () => undefined;
    available = new Promise<void>((done) => {
      resolve = done;
    });
    await previous;
    const hold: Hold = {};
    held = hold;
    return {
      hold,
      release: () => {
        if (held !== hold) return;
        pending--;
        held = null;
        resolve();
      },
    };
  };
  const run = async <T>(operation: () => Promise<T> | T): Promise<T> => {
    const { hold, release } = await lock();
    try {
      return await holding.run(hold, operation);
    } finally {
      release();
    }
  };
  const session: Session = {
    assertIdle() {
      if (pending) throw new Error('Database session busy');
    },
    acquire: async () => (await lock()).release,
    run,
    statement: (execute) =>
      pending === 0 || (held !== null && holding.getStore() === held)
        ? execute()
        : run(execute),
  };
  sessions.set(db, session);
  return session;
}

const TIME_TYPES: ReadonlySet<string | undefined> = new Set([
  'timestamptz',
  'timestamp',
]);

export function deliverTimes(
  rows: readonly Record<string, unknown>[],
  found: {
    readonly columns: readonly string[];
    readonly columnTypes: readonly (string | undefined)[];
  }
): void {
  const times = found.columns.filter((_, at) =>
    TIME_TYPES.has(found.columnTypes[at])
  );
  for (const row of rows)
    for (const column of times) {
      const text = row[column];
      if (typeof text !== 'string') continue;
      const at = new Date(text);
      if (!Number.isNaN(at.getTime())) row[column] = at;
    }
}
