import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { Outage } from './outage';
import type { Travel } from './travel';

export type Saver =
  | { readonly kind: 'command'; readonly id: string }
  | {
      readonly kind: 'delivery';
      readonly consumer: string;
      readonly event: string;
    };

export type SaveTrouble = 'conflicts' | 'fails' | 'loses its answer';

export type SaveWitness = (tx: SqlTx, saver: Saver) => Promise<() => void>;

export type ServerSaves = {
  readonly db: SqlClient;
  readonly madeBy: (saver: Saver) => void;
  readonly isOpen: () => boolean;
  readonly expect: (
    kind: Saver['kind'],
    trouble: SaveTrouble,
    times: number
  ) => void;
  readonly expected: () => SaveTrouble | null;
  readonly calm: () => void;
};

type Expected = {
  readonly kind: Saver['kind'];
  readonly trouble: SaveTrouble;
  readonly times: number;
};

type SaveState = {
  saver: Saver | null;
  open: boolean;
  expected: Expected | null;
};

function takeTrouble(state: SaveState): SaveTrouble | null {
  const { expected, saver } = state;
  if (expected === null || saver?.kind !== expected.kind) return null;
  state.expected =
    expected.times > 1 ? { ...expected, times: expected.times - 1 } : null;
  return expected.trouble;
}

function conflict(): Outage {
  return Object.assign(new Outage('could not serialize access'), {
    code: '40001',
  });
}

function connectionLost(): Outage {
  return new Outage('the connection to the database was lost');
}

export function createServerSaves(args: {
  readonly db: SqlClient;
  readonly travel: Travel;
  readonly witness: SaveWitness;
  readonly saved: () => void;
}): ServerSaves {
  const { db, travel, witness, saved } = args;
  const state: SaveState = { saver: null, open: false, expected: null };
  const transaction: SqlClient['transaction'] = async (body, mode) => {
    if (mode === 'read-only-snapshot') return db.transaction(body, mode);
    await travel.turn();
    const { done, trouble, tell } = await db.transaction(async (tx) => {
      state.saver = null;
      state.open = true;
      try {
        const done = await body(tx);
        const trouble = takeTrouble(state);
        if (trouble === 'conflicts') throw conflict();
        if (trouble === 'fails') throw connectionLost();
        const { saver } = state;
        const tell = saver === null ? null : await witness(tx, saver);
        return { done, trouble, tell };
      } finally {
        state.open = false;
      }
    }, mode);
    tell?.();
    saved();
    if (trouble === 'loses its answer') throw connectionLost();
    return done;
  };
  return {
    db: {
      connect: () => db.connect(),
      disconnect: () => db.disconnect(),
      query: (query) => db.query(query),
      run: (query) => db.run(query),
      prepare: (query) => db.prepare(query),
      transaction,
    },
    madeBy: (saver) => {
      state.saver = saver;
    },
    isOpen: () => state.open,
    expect: (kind, trouble, times) => {
      state.expected = { kind, trouble, times };
    },
    expected: () => state.expected?.trouble ?? null,
    calm: () => {
      state.expected = null;
    },
  };
}
