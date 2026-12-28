import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { CONFLICTS_IN_A_ROW } from './command-faults';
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
    times: number,
    at?: number
  ) => void;
  readonly expected: () => SaveTrouble | null;
  readonly calm: () => void;
};

const ACTIONS = {
  command: {
    conflicts: 'nextSavesConflict',
    fails: 'nextSaveFails',
    'loses its answer': 'nextSaveLosesItsAnswer',
  },
  delivery: {
    conflicts: 'nextDeliveriesConflict',
    fails: 'nextDeliveryFails',
    'loses its answer': 'nextDeliveryLosesItsAnswer',
  },
} as const;

function saveChoice(kind: Saver['kind'], trouble: SaveTrouble, times = 1) {
  return {
    action: ACTIONS[kind][trouble],
    args: trouble === 'conflicts' ? [times] : [],
    phase: trouble === 'loses its answer' ? 'before-ack' : 'before-commit',
  } as const;
}

function saveFaults(faults: FaultRecorder) {
  const slot = createFaultSlot<{ kind: Saver['kind']; trouble: SaveTrouble }>(
    faults
  );
  return {
    expect(
      kind: Saver['kind'],
      trouble: SaveTrouble,
      times: number,
      at?: number
    ) {
      slot.expect(
        { kind, trouble },
        saveChoice(kind, trouble, times),
        at,
        times
      );
    },
    expected: () => slot.pending()?.trouble ?? null,
    calm: slot.calm,
    take(saver: Saver | null) {
      if (!saver) return null;
      if (!slot.pending())
        slot.offer(saver.kind, [
          saveChoice(saver.kind, 'fails'),
          saveChoice(saver.kind, 'loses its answer'),
          ...CONFLICTS_IN_A_ROW.map((times) =>
            saveChoice(saver.kind, 'conflicts', times)
          ),
        ]);
      return slot.take(slot.pending()?.kind === saver.kind);
    },
  };
}

function conflict(): Outage {
  return Object.assign(new Outage('could not serialize access'), {
    code: '40001',
  });
}

function connectionLost(): Outage {
  return new Outage('the connection to the database was lost');
}

type SavePorts = {
  readonly db: SqlClient;
  readonly travel: Travel;
  readonly faults: FaultRecorder;
  readonly witness: SaveWitness;
  readonly saved: () => void;
};

export function createServerSaves(args: SavePorts): ServerSaves {
  const { db, travel, witness, saved } = args;
  const state: { saver: Saver | null; open: boolean } = {
    saver: null,
    open: false,
  };
  const plan = saveFaults(args.faults);
  const transaction: SqlClient['transaction'] = async (body, mode) => {
    if (mode === 'read-only-snapshot') return db.transaction(body, mode);
    await travel.turn();
    const { done, trouble, tell } = await db.transaction(async (tx) => {
      state.saver = null;
      state.open = true;
      try {
        const done = await body(tx);
        const trouble = plan.take(state.saver);
        if (trouble && trouble.value.trouble !== 'loses its answer') {
          trouble.fire();
          throw trouble.value.trouble === 'conflicts'
            ? conflict()
            : connectionLost();
        }
        const { saver } = state;
        const tell = saver === null ? null : await witness(tx, saver);
        return { done, trouble, tell };
      } finally {
        state.open = false;
      }
    }, mode);
    tell?.();
    saved();
    if (trouble) {
      trouble.fire();
      throw connectionLost();
    }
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
      assert.ok(state.open, 'only an open save has a maker');
      state.saver = saver;
    },
    isOpen: () => state.open,
    expect: plan.expect,
    expected: plan.expected,
    calm: plan.calm,
  };
}
