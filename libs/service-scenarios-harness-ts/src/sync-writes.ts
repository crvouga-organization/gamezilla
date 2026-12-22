import type { TimelineEntry } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import type { ScenarioProbe } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import type { AbstractMemory } from '@pkgs/sync-engine-harness-ts/abstract-state';
import {
  abstractStepViolations,
  emptyAbstractMemory,
  observeAbstractState,
  remember,
} from '@pkgs/sync-engine-harness-ts/abstract-state';
import { peerClientIdsSharingRawDb } from '@pkgs/sync-engine-harness-ts/lifecycle';
import {
  appendNote,
  serverRejectNote,
} from '@pkgs/sync-engine-harness-ts/mutations';
import {
  isToleratedPoolError,
  oweRestart,
} from '@pkgs/sync-engine-harness-ts/pool-support';
import type { SyncHarness } from '@pkgs/sync-engine-harness-ts/scenario-system';
import { clientIds } from '@pkgs/sync-engine-harness-ts/sync-observations';
import type { LedgerWrite } from '@pkgs/sync-engine-harness-ts/write-ledger';
import fc from 'fast-check';

export type WriteRule = 'kept' | 'counts-once' | 'verdict-is-final';

type WriteRecord = {
  readonly writes: LedgerWrite[];
  readonly forgotten: Set<string>;
  readonly broken: Map<WriteRule, string>;
  readonly memory: AbstractMemory;
  asked: number;
  seen: number;
  unsettled: string | null;
  late: string | null;
};

export type SyncWorld = SyncHarness & {
  readonly record: WriteRecord;
  readonly stopped: WeakSet<object>;
};

export function openRecord(): WriteRecord {
  return {
    writes: [],
    forgotten: new Set(),
    broken: new Map(),
    memory: emptyAbstractMemory(),
    asked: 0,
    seen: 0,
    unsettled: null,
    late: null,
  };
}

export const SHARED_NOTES = [0, 1, 2] as const;

type Write = {
  readonly by: string;
  readonly note: number;
  readonly refused: boolean;
};

export async function save(
  world: SyncWorld,
  { by, note, refused }: Write
): Promise<void> {
  const client = world.clients.get(by);
  if (client === undefined) return;
  const { record } = world;
  record.asked += 1;
  const piece = `<${by}#${String(record.asked)}>`;
  const noteId = refused
    ? `refused-${String(record.asked)}`
    : `shared-${String(note)}`;
  const saved = refused
    ? await client.mutate(serverRejectNote, { id: noteId, body: piece })
    : await client.mutate(appendNote, { id: noteId, piece });
  if (saved.ok)
    record.writes.push({
      clientId: by,
      mutationId: saved.mutationId,
      noteId,
      piece,
      refusable: refused,
    });
}

export const write = defineAction({
  name: 'write',
  weight: 8,
  enabled: (world: SyncWorld) => world.clients.size > 0,
  sample: (world: SyncWorld) =>
    gen(
      fc.record({
        by: fc.constantFrom(...clientIds(world)),
        note: fc.constantFrom<number>(...SHARED_NOTES),
        refused: fc.nat({ max: 5 }).map((roll) => roll === 0),
      })
    ),
  act: async (world: SyncWorld, wanted: Write) => {
    try {
      await save(world, wanted);
    } catch (error) {
      if (!isToleratedPoolError(error)) throw error;
    }
    if (!world.clients.has(wanted.by)) oweRestart(world, wanted.by);
  },
});

function devicesThatForgot(
  world: SyncWorld,
  { action, args }: TimelineEntry
): readonly string[] {
  const [device, how] = args;
  if (typeof device !== 'string') return [];
  if (action === 'restart') return [device];
  return action === 'tamperLocalStorage' && how === 'corruptQueuedArgs'
    ? [device, ...peerClientIdsSharingRawDb(world.clients, device)]
    : [];
}

function forgetWhatIsGone(
  world: SyncWorld,
  latest: readonly TimelineEntry[]
): void {
  const devices = new Set([
    ...world.runtime.owed.fresh,
    ...latest.flatMap((entry) => devicesThatForgot(world, entry)),
  ]);
  for (const { clientId, mutationId } of world.record.writes)
    if (devices.has(clientId)) world.record.forgotten.add(mutationId);
}

const RULE_OF: Readonly<Record<string, WriteRule>> = {
  'SYNC-01': 'kept',
  'SYNC-02': 'counts-once',
  'SYNC-03': 'verdict-is-final',
  'SYNC-05': 'kept',
};

const RULE_LABEL = 'SYNC-00'.length;

export function writesToKeep({ record }: SyncWorld): readonly LedgerWrite[] {
  return record.writes.filter(
    ({ mutationId }) => !record.forgotten.has(mutationId)
  );
}

export async function judgeWrites({
  run,
  surface,
  timeline,
}: ScenarioProbe<SyncWorld>): Promise<void> {
  const { record } = surface;
  forgetWhatIsGone(surface, timeline.slice(record.seen));
  record.seen = timeline.length;
  const state = await observeAbstractState(run, record.writes);
  const kept = writesToKeep(surface);
  const gone = record.writes.filter((known) => !kept.includes(known));
  const judged = [
    ...abstractStepViolations(record.memory, state, kept),
    ...abstractStepViolations(record.memory, state, gone).filter(
      (violation) => RULE_OF[violation.slice(0, RULE_LABEL)] !== 'kept'
    ),
  ];
  for (const violation of judged) {
    const rule = RULE_OF[violation.slice(0, RULE_LABEL)] ?? 'verdict-is-final';
    if (!record.broken.has(rule)) record.broken.set(rule, violation);
  }
  remember(record.memory, state);
}
