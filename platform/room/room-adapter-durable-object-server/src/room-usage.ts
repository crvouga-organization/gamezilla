import { Assert } from '@platform/assert-shared/assert';
import type { Clock } from '@platform/clock-shared/types';
import type {
  DurableObjectInstanceState,
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
  RoomUsageSink,
  RoomUsageSummary,
  RoomUsageTrigger,
} from '@platform/room-adapter-durable-object-shared/types';
import type { RoomModuleName } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND } from '@platform/room-shared/wire';
import type { WsMeta } from './hibernation-restore';
import { emitRoomUsageSummary } from './observability';

const crash: Assert = Assert.crash();

type ModuleUsageEntry = {
  storageWrites: number;
  storageReads: number;
  connectionsOpened: number;
  commandsHandled: number;
  awakeMs: number;
  hibernationRestores: number;
  activeCount: number;
  activeSince: number | null;
  dirty: boolean;
  forgotten: boolean;
};

function emptyEntry(): ModuleUsageEntry {
  return {
    storageWrites: 0,
    storageReads: 0,
    connectionsOpened: 0,
    commandsHandled: 0,
    awakeMs: 0,
    hibernationRestores: 0,
    activeCount: 0,
    activeSince: null,
    dirty: false,
    forgotten: false,
  };
}

function wrapGet(
  tx: DurableObjectKvTransaction,
  onRead: (count: number) => void
): DurableObjectKvTransaction['get'] {
  return <T = unknown>(key: string): Promise<T | undefined> => {
    onRead(1);
    return tx.get<T>(key);
  };
}

function wrapPut(
  tx: DurableObjectKvTransaction,
  onWrite: (count: number) => void
): DurableObjectKvTransaction['put'] {
  function put(key: string, value: unknown): Promise<void>;
  function put(entries: Record<string, unknown>): Promise<void>;
  function put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    if (typeof key === 'string') {
      onWrite(1);
      return tx.put(key, value);
    }
    const count = Object.keys(key).length;
    if (count > 0) onWrite(count);
    return tx.put(key);
  }
  return put;
}

function wrapList(
  tx: DurableObjectKvTransaction,
  onRead: (count: number) => void
): DurableObjectKvTransaction['list'] {
  return async <T = unknown>(
    options?: Parameters<DurableObjectKvTransaction['list']>[0]
  ): Promise<Map<string, T>> => {
    let rows = 1;
    try {
      const result =
        options === undefined ? await tx.list<T>() : await tx.list<T>(options);
      rows = Math.max(1, result.size);
      return result;
    } finally {
      onRead(rows);
    }
  };
}

function wrapKvTransaction(
  tx: DurableObjectKvTransaction,
  onRead: (count: number) => void,
  onWrite: (count: number) => void
): DurableObjectKvTransaction {
  return {
    get: wrapGet(tx, onRead),
    put: wrapPut(tx, onWrite),
    delete: (key) => {
      onWrite(1);
      return tx.delete(key);
    },
    list: wrapList(tx, onRead),
  };
}

function wrapKvStorage(
  storage: DurableObjectKvStorage,
  onRead: (count: number) => void,
  onWrite: (count: number) => void
): DurableObjectKvStorage {
  const wrapped: DurableObjectKvStorage = {
    ...wrapKvTransaction(storage, onRead, onWrite),
    transaction: (body) =>
      storage.transaction((tx) => body(wrapKvTransaction(tx, onRead, onWrite))),
    deleteAll: () => {
      onWrite(1);
      return storage.deleteAll();
    },
  };
  if (storage.getAlarm !== undefined) {
    wrapped.getAlarm = async () => {
      onRead(1);
      return (await storage.getAlarm?.()) ?? null;
    };
  }
  if (storage.setAlarm !== undefined) {
    wrapped.setAlarm = async (ms: number) => {
      onWrite(1);
      await storage.setAlarm?.(ms);
    };
  }
  if (storage.deleteAlarm !== undefined) {
    wrapped.deleteAlarm = async () => {
      onWrite(1);
      await storage.deleteAlarm?.();
    };
  }
  return wrapped;
}

export function countClientCommands(parsed: unknown): number {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return 0;
  }
  if (!('kind' in parsed)) return 0;
  if (parsed.kind === ROOM_WIRE_KIND.command) return 1;
  if (parsed.kind === ROOM_WIRE_KIND.commands && 'commands' in parsed) {
    return Array.isArray(parsed.commands) ? parsed.commands.length : 0;
  }
  return 0;
}

export function hasAttachedModuleSocket(
  ctx: DurableObjectInstanceState,
  wsMeta: WeakMap<WebSocket, WsMeta<string>>,
  moduleName: RoomModuleName
): boolean {
  for (const socket of ctx.getWebSockets(moduleName)) {
    if (wsMeta.get(socket)?.moduleName === moduleName) return true;
  }
  return false;
}

export class RoomUsageTracker {
  private readonly entries = new Map<RoomModuleName, ModuleUsageEntry>();
  private readonly clock: Clock;
  private readonly sink: RoomUsageSink | undefined;

  constructor(clock: Clock, sink?: RoomUsageSink | undefined) {
    crash.defined(clock, 'room usage tracker requires clock');
    this.clock = clock;
    this.sink = sink;
  }

  private entryFor(moduleName: RoomModuleName): ModuleUsageEntry {
    let entry = this.entries.get(moduleName);
    if (entry === undefined) {
      entry = emptyEntry();
      this.entries.set(moduleName, entry);
    }
    return entry;
  }

  recordStorageRead(moduleName: RoomModuleName, count = 1): void {
    crash.nonNegativeInteger(count, 'storage read count must be non-negative');
    if (count === 0) return;
    const entry = this.entryFor(moduleName);
    entry.storageReads += count;
    entry.dirty = true;
  }

  recordStorageWrite(moduleName: RoomModuleName, count = 1): void {
    crash.nonNegativeInteger(count, 'storage write count must be non-negative');
    if (count === 0) return;
    const entry = this.entryFor(moduleName);
    entry.storageWrites += count;
    entry.dirty = true;
  }

  recordConnectionOpened(moduleName: RoomModuleName): void {
    const entry = this.entryFor(moduleName);
    entry.forgotten = false;
    entry.connectionsOpened += 1;
    entry.dirty = true;
  }

  recordCommandHandled(moduleName: RoomModuleName, count = 1): void {
    crash.nonNegativeInteger(count, 'command count must be non-negative');
    if (count === 0) return;
    const entry = this.entryFor(moduleName);
    entry.commandsHandled += count;
    entry.dirty = true;
  }

  recordHibernationRestore(
    moduleName: RoomModuleName,
    elapsedMs: number
  ): void {
    const entry = this.entryFor(moduleName);
    entry.hibernationRestores += 1;
    if (Number.isFinite(elapsedMs) && elapsedMs > 0) {
      entry.awakeMs += elapsedMs;
    }
    entry.dirty = true;
  }

  beginActive(moduleName: RoomModuleName): void {
    const entry = this.entryFor(moduleName);
    if (entry.activeCount === 0) {
      entry.activeSince = this.clock.now();
    }
    entry.activeCount += 1;
  }

  endActive(moduleName: RoomModuleName): void {
    const entry = this.entries.get(moduleName);
    if (entry === undefined || entry.activeCount === 0) return;
    entry.activeCount -= 1;
    if (entry.activeCount === 0 && entry.activeSince !== null) {
      const elapsed = this.clock.now() - entry.activeSince;
      if (Number.isFinite(elapsed) && elapsed > 0) entry.awakeMs += elapsed;
      entry.activeSince = null;
    }
  }

  async trackActive<T>(
    moduleName: RoomModuleName,
    run: () => Promise<T>
  ): Promise<T> {
    this.beginActive(moduleName);
    try {
      return await run();
    } finally {
      this.endActive(moduleName);
    }
  }

  emit(
    moduleName: RoomModuleName,
    trigger: RoomUsageTrigger
  ): RoomUsageSummary | null {
    const entry = this.entries.get(moduleName);
    if (
      entry === undefined ||
      !entry.dirty ||
      (entry.forgotten && trigger === 'last_detach')
    ) {
      return null;
    }
    if (entry.activeSince !== null) {
      const now = this.clock.now();
      const elapsed = now - entry.activeSince;
      if (Number.isFinite(elapsed) && elapsed > 0) entry.awakeMs += elapsed;
      entry.activeSince = now;
    }
    const summary: RoomUsageSummary = {
      event: 'room.usage_summary',
      moduleName,
      trigger,
      storageWrites: entry.storageWrites,
      storageReads: entry.storageReads,
      connectionsOpened: entry.connectionsOpened,
      commandsHandled: entry.commandsHandled,
      awakeMs: entry.awakeMs,
      hibernationRestores: entry.hibernationRestores,
    };
    entry.storageWrites = 0;
    entry.storageReads = 0;
    entry.connectionsOpened = 0;
    entry.commandsHandled = 0;
    entry.awakeMs = 0;
    entry.hibernationRestores = 0;
    entry.dirty = false;
    if (trigger === 'forgotten') entry.forgotten = true;
    emitRoomUsageSummary(summary, this.sink);
    return summary;
  }

  emitIfLastDetached(
    ctx: DurableObjectInstanceState,
    wsMeta: WeakMap<WebSocket, WsMeta<string>>,
    moduleName: RoomModuleName
  ): void {
    if (!hasAttachedModuleSocket(ctx, wsMeta, moduleName)) {
      this.emit(moduleName, 'last_detach');
    }
  }

  wrapStorage(
    storage: DurableObjectKvStorage,
    moduleName: RoomModuleName
  ): DurableObjectKvStorage {
    return wrapKvStorage(
      storage,
      (count) => this.recordStorageRead(moduleName, count),
      (count) => this.recordStorageWrite(moduleName, count)
    );
  }

  wrapContext(
    ctx: DurableObjectInstanceState,
    moduleName: RoomModuleName
  ): DurableObjectInstanceState {
    const wrapped: DurableObjectInstanceState = {
      acceptWebSocket: (ws, tags) =>
        tags === undefined
          ? ctx.acceptWebSocket(ws)
          : ctx.acceptWebSocket(ws, tags),
      getWebSockets: (tag) =>
        tag === undefined ? ctx.getWebSockets() : ctx.getWebSockets(tag),
      storage: this.wrapStorage(ctx.storage, moduleName),
      blockConcurrencyWhile: (fn) => ctx.blockConcurrencyWhile(fn),
      waitUntil: (promise) => ctx.waitUntil(promise),
    };
    if (ctx.setWebSocketAutoResponse !== undefined) {
      wrapped.setWebSocketAutoResponse = (pair) =>
        ctx.setWebSocketAutoResponse?.(pair);
    }
    return wrapped;
  }
}
