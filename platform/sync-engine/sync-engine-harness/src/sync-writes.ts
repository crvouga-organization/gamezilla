import type { TimelineEntry } from '@platform/deterministic-scenario-shared/outcome';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import sql from '@platform/sql-shared/sql';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type {
  AbstractMemory,
  AbstractState,
  SavedMutation,
} from './abstract-state';
import {
  abstractStepViolations,
  emptyAbstractMemory,
  observeAbstractState,
  remember,
} from './abstract-state';
import { HarnessProcessDied } from './harness-process-died';
import { peerClientIdsSharingRawDb } from './lifecycle';
import { appendNote, serverRejectNote, setNote } from './mutations';
import { isToleratedPoolError, oweRestart } from './pool-support';
import { liveNotes } from './reads';
import type { SyncHarness } from './scenario-system';
import type { NotesShown, ShownBefore } from './shown-notes';
import { rememberShown, textTakenBack } from './shown-notes';
import { clientIds } from './sync-observations';
import type { LedgerWrite } from './write-ledger';

export type WriteRule =
  | 'kept'
  | 'counts-once'
  | 'verdict-is-final'
  | 'shown-while-waiting'
  | 'never-goes-back';

type WriteRecord = {
  readonly writes: LedgerWrite[];
  readonly forgotten: Set<string>;
  readonly altered: Set<string>;
  readonly corruptedOn: WeakMap<object, Set<string>>;
  readonly unlikeTheApp: Set<string>;
  readonly broken: Map<WriteRule, string>;
  readonly memory: AbstractMemory;
  readonly shownBefore: ShownBefore;
  asked: number;
  seen: number;
  stuck: string | null;
  unsettled: string | null;
  late: string | null;
  outdated: string | null;
  missed: string | null;
};

export type SyncWorld = SyncHarness & {
  readonly record: WriteRecord;
};

export function openRecord(): WriteRecord {
  return {
    writes: [],
    forgotten: new Set(),
    altered: new Set(),
    corruptedOn: new WeakMap(),
    unlikeTheApp: new Set(),
    broken: new Map(),
    memory: emptyAbstractMemory(),
    shownBefore: new Map(),
    asked: 0,
    seen: 0,
    stuck: null,
    unsettled: null,
    late: null,
    outdated: null,
    missed: null,
  };
}

export const SHARED_NOTES = [0, 1, 2] as const;

type Write = {
  readonly by: string;
  readonly note: number;
  readonly refused: boolean;
};

type Writer = NonNullable<ReturnType<SyncWorld['clients']['get']>>;

type Text = Pick<LedgerWrite, 'noteId' | 'piece' | 'refusable'>;

async function committedMutation(
  { serial }: Writer['dbBundle'],
  piece: string
): Promise<string | undefined> {
  const [row] = await serial.query(sql<{ id: string }>`
    SELECT id FROM sync_engine_mutations
    WHERE deleted_at IS NULL AND instr(args, ${piece}) > 0
  `);
  return row?.id;
}

async function saveText(
  { record, clients }: SyncWorld,
  by: string,
  save: (writer: Writer, text: Text) => ReturnType<Writer['mutate']>,
  name: (number: string) => Pick<Text, 'noteId' | 'refusable'>
): Promise<void> {
  const writer = clients.get(by);
  if (writer === undefined) return;
  record.asked += 1;
  const number = String(record.asked);
  const text = { ...name(number), piece: `<${by}#${number}>` };
  const keep = (mutationId: string) =>
    record.writes.push({ clientId: by, mutationId, ...text });
  const { dbBundle } = writer;
  try {
    const saved = await save(writer, text);
    if (saved.ok) keep(saved.mutationId);
  } catch (error) {
    if (error instanceof HarnessProcessDied) {
      const committed = await committedMutation(dbBundle, text.piece);
      if (committed !== undefined) keep(committed);
    }
    throw error;
  }
}

const addToSharedNote = (
  world: SyncWorld,
  { by, note }: Pick<Write, 'by' | 'note'>
): Promise<void> =>
  saveText(
    world,
    by,
    (writer, { noteId, piece }) =>
      writer.mutate(appendNote, { id: noteId, piece }),
    () => ({ noteId: `shared-${String(note)}`, refusable: false })
  );

const writeRefusedNote = (world: SyncWorld, by: string): Promise<void> =>
  saveText(
    world,
    by,
    (writer, { noteId, piece }) =>
      writer.mutate(serverRejectNote, { id: noteId, body: piece }),
    (number) => ({ noteId: `refused-${number}`, refusable: true })
  );

export const writeNewNote = (world: SyncWorld, by: string): Promise<void> =>
  saveText(
    world,
    by,
    (writer, { noteId, piece }) =>
      writer.mutate(setNote, { id: noteId, body: piece }),
    (number) => ({ noteId: `new-${number}`, refusable: false })
  );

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
      await (wanted.refused
        ? writeRefusedNote(world, wanted.by)
        : addToSharedNote(world, wanted));
    } catch (error) {
      if (!isToleratedPoolError(error)) throw error;
    }
    if (!world.clients.has(wanted.by)) oweRestart(world, wanted.by);
  },
});

type Damage = 'corruptQueuedArgs' | 'flipDomainRow';

function devicesTampered(
  world: SyncWorld,
  { action, args, sites }: TimelineEntry
): readonly string[] {
  const [device] = args;
  return action === 'tamperLocalStorage' &&
    typeof device === 'string' &&
    sites?.[action]?.some((site) => site.fired)
    ? [device, ...peerClientIdsSharingRawDb(world.clients, device)]
    : [];
}

function devicesDamaged(
  world: SyncWorld,
  entry: TimelineEntry,
  damage: Damage
): readonly string[] {
  return entry.args[1] === damage ? devicesTampered(world, entry) : [];
}

function devicesEmptied({ action, args }: TimelineEntry): readonly string[] {
  const [device] = args;
  return action === 'restart' && typeof device === 'string' ? [device] : [];
}

function devicesCleared(
  { clients }: SyncWorld,
  { action, args }: TimelineEntry
): readonly string[] {
  const [device] = args;
  return action === 'clearLocalData' && typeof device === 'string'
    ? [device, ...peerClientIdsSharingRawDb(clients, device)]
    : [];
}

function rawStorageOf(world: SyncWorld, device: string): object | undefined {
  return (
    world.clients.get(device)?.dbBundle.raw ??
    world.runtime.kernel.metas.get(device)?.lastDbBundle?.raw
  );
}

function recordCorrupted(
  world: SyncWorld,
  device: string,
  mutationId: string
): void {
  const storage = rawStorageOf(world, device);
  if (storage === undefined) return;
  const existing = world.record.corruptedOn.get(storage);
  if (existing !== undefined) {
    existing.add(mutationId);
    return;
  }
  world.record.corruptedOn.set(storage, new Set([mutationId]));
}

function wasAlreadyDrained(
  { memory }: WriteRecord,
  clientId: string,
  mutationId: string
): boolean {
  return (
    memory.verdicts.has(mutationId) &&
    memory.pending.get(clientId)?.has(mutationId) !== true
  );
}

function forgetShown(world: SyncWorld, latest: readonly TimelineEntry[]): void {
  for (const device of [
    ...latest.flatMap((entry) => devicesCleared(world, entry)),
    ...latest.flatMap((entry) => devicesTampered(world, entry)),
  ])
    world.record.shownBefore.delete(device);
}

function savedWrites({ record, runtime }: SyncWorld): readonly SavedMutation[] {
  return [...record.writes, ...runtime.savedMutations];
}

function noteDamage(world: SyncWorld, latest: readonly TimelineEntry[]): void {
  const { forgotten, altered } = world.record;
  const corrupted = new Set(
    latest.flatMap((entry) => devicesDamaged(world, entry, 'corruptQueuedArgs'))
  );
  const emptied = new Set([
    ...world.runtime.owed.fresh,
    ...latest.flatMap(devicesEmptied),
    ...corrupted,
  ]);
  const damaged = new Set(
    latest.flatMap((entry) => devicesDamaged(world, entry, 'flipDomainRow'))
  );
  for (const device of latest.flatMap((entry) => devicesTampered(world, entry)))
    world.record.unlikeTheApp.add(device);
  for (const { clientId, mutationId } of savedWrites(world)) {
    if (emptied.has(clientId)) forgotten.add(mutationId);
    if (
      corrupted.has(clientId) &&
      !wasAlreadyDrained(world.record, clientId, mutationId)
    )
      recordCorrupted(world, clientId, mutationId);
    if (damaged.has(clientId)) altered.add(mutationId);
  }
}

async function notesShown({
  run,
  surface,
}: ScenarioProbe<SyncWorld>): Promise<NotesShown> {
  const shown = new Map<string, ReadonlyMap<string, string>>();
  for (const device of clientIds(surface)) {
    const notes = await run.read(liveNotes, device);
    shown.set(device, new Map(notes.map(({ id, body }) => [id, body])));
  }
  return shown;
}

function hiddenWhileWaiting(
  world: SyncWorld,
  { pending }: AbstractState,
  shown: NotesShown
): string | null {
  const hidden = writesToKeep(world).find(
    ({ clientId, mutationId, noteId, piece }) =>
      !world.record.altered.has(mutationId) &&
      pending.get(clientId)?.has(mutationId) === true &&
      shown.get(clientId)?.get(noteId)?.includes(piece) === false
  );
  if (hidden === undefined) return null;
  const { clientId, noteId, piece } = hidden;
  return `${clientId} shows ${noteId} as "${shown.get(clientId)?.get(noteId) ?? ''}" without ${piece}, which still waits there`;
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

export async function judgeWrites(
  probe: ScenarioProbe<SyncWorld>
): Promise<void> {
  const { run, surface, timeline } = probe;
  const { record } = surface;
  const latest = timeline.slice(record.seen);
  noteDamage(surface, latest);
  forgetShown(surface, latest);
  record.seen = timeline.length;
  const shown = await notesShown(probe);
  const state = await observeAbstractState(run, record.writes);
  const hidden = hiddenWhileWaiting(surface, state, shown);
  if (hidden !== null && !record.broken.has('shown-while-waiting'))
    record.broken.set('shown-while-waiting', hidden);
  const look = {
    shown,
    storageOf: (device: string) => surface.clients.get(device)?.dbBundle.raw,
    state,
    writes: record.writes,
    excused: (storage: object | undefined, mutationId: string) =>
      storage !== undefined &&
      record.corruptedOn.get(storage)?.has(mutationId) === true,
  };
  const takenBack = textTakenBack(record.shownBefore, look);
  if (takenBack !== null && !record.broken.has('never-goes-back'))
    record.broken.set('never-goes-back', takenBack);
  rememberShown(record.shownBefore, look);
  const saved = savedWrites(surface);
  const kept = saved.filter(
    ({ mutationId }) => !record.forgotten.has(mutationId)
  );
  const gone = saved.filter(({ mutationId }) =>
    record.forgotten.has(mutationId)
  );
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
