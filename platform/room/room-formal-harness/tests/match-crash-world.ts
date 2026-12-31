import { serialize } from 'node:v8';
import { assert } from '@platform/assert-shared/singleton';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import {
  DurableObjectRoomStorage,
} from '@platform/room-adapter-durable-object-shared/storage';
import type {
  EntryHolders,
  HeldEntries,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import {
  TransactionalKv,
} from '@platform/room-formal-harness/transactional-kv';
import { RoomServer } from '@platform/room-server/room-server';
import type {
  RoomTamperRefusal,
} from '@platform/room-shared/room-server-types';
import {
  createTimerScheduleStack,
} from '@platform/room-shared/timer-schedule-stack';
import type { LogEntry, RoomState } from '@platform/room-shared/types';
import {
  type ReturnedEntries,
  returnedEntries,
  type Unsaved,
} from '@platform/room-shared/unsaved';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  crashMatchModule,
  type Player,
  readCrashGame,
  START_MS,
} from './match-crash-module';

export {
  buildChessMove,
  DrawCrashMatch,
  FlagCrashMatch,
  ResignCrashMatch,
  StartCrashMatch,
} from './match-crash-module';

export const MATCH_TOPIC = 'match-crash:game-1';
export const OTHER_MATCH_TOPIC = 'match-crash:other-game';
export const MAX_HELD_BYTES = 12_000;
export const MAX_ATTACHMENT_BYTES = 16_384;
export const WS_CLOSE_SERVICE_RESTART = 1012;

const utf8 = new TextEncoder();

export type PersistedDevice = {
  readonly log: readonly LogEntry[];
  readonly unsaved: Unsaved | null;
};

export type DeviceSlot = {
  readonly id: Player;
  log: LogEntry[];
  unsaved: Unsaved | null;
  persisted: PersistedDevice | null;
  connected: boolean;
  dropIncoming: boolean;
  readonly closeCodes: number[];
  readonly frames: ServerToClientWire[];
};

export type HolderMetrics = {
  maxHeldChars: number;
  maxHeldBytes: number;
  maxAttachmentBytes: number;
  rejectedHolds: number;
};

type SyncOverride = {
  readonly returns?: ReturnedEntries | null;
  readonly fromSeq?: number;
};

type WorldCtx = {
  readonly topic: string;
  readonly kv: TransactionalKv;
  readonly clock: ReturnType<typeof createHarnessClock>['clock'];
  readonly timers: ReturnType<typeof createHarnessClock>['timers'];
  readonly devices: Map<Player, DeviceSlot>;
  readonly pool: ReturnType<typeof makeHolderPool>;
  readonly tampers: RoomTamperRefusal[];
  wakes: Promise<void>[];
  counters: { key: number; cmd: number; wake: number };
  storage: DurableObjectRoomStorage | null;
  server: RoomServer<RoomState, Message, Message, string> | null;
  disposeSchedule: () => void;
};

function makeDevice(id: Player): DeviceSlot {
  return {
    id,
    log: [],
    unsaved: null,
    persisted: null,
    connected: false,
    dropIncoming: false,
    closeCodes: [],
    frames: [],
  };
}

function appendEntries(
  device: DeviceSlot,
  entries: readonly LogEntry[]
): void {
  const seen = new Set(device.log.map((e) => e.seq));
  for (const entry of entries) if (!seen.has(entry.seq)) device.log.push(entry);
  device.log.sort((a, b) => a.seq - b.seq);
}

function receiveOnDevice(device: DeviceSlot, raw: unknown): void {
  if (device.dropIncoming) return;
  const frame = parseServerToClientWire(raw);
  if (frame === null) return;
  device.frames.push(frame);
  if (
    frame.kind !== ROOM_WIRE_KIND.welcome &&
    frame.kind !== ROOM_WIRE_KIND.committed
  )
    return;
  appendEntries(device, frame.entries);
  device.unsaved = frame.unsaved ?? null;
  device.persisted = JSON.parse(
    JSON.stringify({ log: device.log, unsaved: device.unsaved })
  ) as PersistedDevice;
}

export function deviceReturns(device: DeviceSlot): ReturnedEntries | null {
  return returnedEntries(device.unsaved, device.log);
}

function measureAttachment(topic: string, held: HeldEntries) {
  const json = JSON.stringify(held);
  const bytes = utf8.encode(json).byteLength;
  const attachment = {
    connId: 'conn-alice',
    identityRaw: 'alice',
    clientId: 'client-alice',
    moduleName: crashMatchModule.name,
    topic,
    traceparent: null,
    grants: [],
    keepsEntries: true,
    held,
  };
  return {
    chars: json.length,
    bytes,
    attached: serialize(attachment).byteLength,
  };
}

// Mirrors entry-holders.ts (12,000 UTF-8 bytes) and dialled-line.ts (16,384).
function makeHolderPool(
  topic: string,
  devices: ReadonlyMap<Player, DeviceSlot>
) {
  let held: HeldEntries | null = null;
  const metrics: HolderMetrics = {
    maxHeldChars: 0,
    maxHeldBytes: 0,
    maxAttachmentBytes: 0,
    rejectedHolds: 0,
  };
  const holders: EntryHolders = {
    hold(next) {
      const m = measureAttachment(topic, next);
      if (m.bytes > MAX_HELD_BYTES || m.attached > MAX_ATTACHMENT_BYTES) {
        metrics.rejectedHolds += 1;
        return false;
      }
      metrics.maxHeldChars = Math.max(metrics.maxHeldChars, m.chars);
      metrics.maxHeldBytes = Math.max(metrics.maxHeldBytes, m.bytes);
      metrics.maxAttachmentBytes = Math.max(
        metrics.maxAttachmentBytes,
        m.attached
      );
      if (![...devices.values()].some((d) => d.connected)) return false;
      held = structuredClone(next);
      return true;
    },
    release: () => {
      held = null;
    },
    held: () => (held === null ? null : structuredClone(held)),
  };
  const clear = (): void => {
    held = null;
  };
  return { holders, metrics, clear };
}

function requireDevice(ctx: WorldCtx, who: Player): DeviceSlot {
  const dev = ctx.devices.get(who);
  assert.defined(dev, 'player exists');
  return dev;
}

function requireServer(ctx: WorldCtx) {
  assert.defined(ctx.server, 'room server is awake');
  return ctx.server;
}

function requireStorage(ctx: WorldCtx) {
  assert.defined(ctx.storage, 'room storage is open');
  return ctx.storage;
}

async function openServer(ctx: WorldCtx): Promise<void> {
  const schedule = createTimerScheduleStack({
    clock: ctx.clock,
    timers: ctx.timers,
    topic: ctx.topic,
    createId: () => `wake-${String((ctx.counters.wake += 1))}`,
    enqueueWake: (work) => {
      ctx.wakes.push(work());
    },
  });
  const storage = new DurableObjectRoomStorage(ctx.kv, crashMatchModule.name, {
    holders: ctx.pool.holders,
    createKey: () => `seal-key-${String((ctx.counters.key += 1))}`,
  });
  const server = new RoomServer({
    topic: ctx.topic,
    module: crashMatchModule,
    storage,
    clock: ctx.clock,
    timers: ctx.timers,
    effectHandlers: [schedule.handler],
    onTamper: (event) => ctx.tampers.push(event),
  });
  schedule.bindInject((args) => server.injectCommand(args));
  ctx.disposeSchedule = schedule.dispose;
  ctx.storage = storage;
  ctx.server = server;
  await server.ready;
}

function stopServer(ctx: WorldCtx): void {
  ctx.disposeSchedule();
  ctx.server?.dispose();
  for (const dev of ctx.devices.values()) dev.connected = false;
}

function attachDevice(ctx: WorldCtx, who: Player): void {
  const dev = requireDevice(ctx, who);
  dev.connected = true;
  requireServer(ctx).attach({
    id: `conn-${who}`,
    actor: { id: who, clientId: `client-${who}` },
    send: (raw) => receiveOnDevice(dev, raw),
  });
}

async function syncDevice(
  ctx: WorldCtx,
  who: Player,
  override?: SyncOverride
): Promise<void> {
  const dev = requireDevice(ctx, who);
  const returns =
    override !== undefined && 'returns' in override
      ? override.returns
      : deviceReturns(dev);
  const fromSeq = override?.fromSeq ?? dev.log.at(-1)?.seq ?? 0;
  await requireServer(ctx)
    .peer(`conn-${who}`, who)
    .receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq,
      keepsEntries: true,
      ...(returns === null || returns === undefined ? {} : { returns }),
    });
}

function restartDeviceState(ctx: WorldCtx, who: Player): void {
  const dev = requireDevice(ctx, who);
  const saved = dev.persisted;
  dev.log = saved === null ? [] : structuredClone([...saved.log]);
  dev.unsaved = saved === null ? null : structuredClone(saved.unsaved);
  dev.connected = false;
  dev.frames.length = 0;
}

async function sendCommand(
  ctx: WorldCtx,
  who: Player,
  payload: Message,
  opts: { readonly id?: string; readonly ts?: number }
): Promise<void> {
  const id = opts.id ?? `cmd-${String((ctx.counters.cmd += 1))}`;
  await requireServer(ctx)
    .peer(`conn-${who}`, who)
    .receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id,
      ts: opts.ts ?? ctx.clock.now(),
      payload,
    });
}

function connectionApi(ctx: WorldCtx) {
  return {
    attach: (who: Player) => attachDevice(ctx, who),
    sync: (who: Player, override?: SyncOverride) =>
      syncDevice(ctx, who, override),
    connect: async (who: Player) => {
      if (requireServer(ctx).missesEntries)
        requireDevice(ctx, who).closeCodes.push(WS_CLOSE_SERVICE_RESTART);
      attachDevice(ctx, who);
      await syncDevice(ctx, who);
    },
    disconnect: async (who: Player) => {
      requireDevice(ctx, who).connected = false;
      requireServer(ctx).detach(`conn-${who}`);
      // Mirrors RoomDurableObjectAdapterBase.leave -> scheduleModuleFlush.
      await requireStorage(ctx).flush();
    },
  };
}

function lifecycleApi(ctx: WorldCtx) {
  return {
    crash: async () => {
      for (const dev of ctx.devices.values())
        if (dev.connected) dev.closeCodes.push(WS_CLOSE_SERVICE_RESTART);
      stopServer(ctx);
      ctx.pool.clear();
      await openServer(ctx);
    },
    sleep: async () => {
      stopServer(ctx);
      await openServer(ctx);
    },
    restartDevice: (who: Player) => restartDeviceState(ctx, who),
    advance: async (ms: number) => {
      ctx.clock.advance(ms);
      const pending = ctx.wakes;
      ctx.wakes = [];
      await Promise.all(pending);
    },
  };
}

function worldApi(ctx: WorldCtx) {
  const readLog = () =>
    new DurableObjectRoomStorage(ctx.kv, crashMatchModule.name);
  return {
    kv: ctx.kv,
    clock: ctx.clock,
    tampers: ctx.tampers,
    metrics: ctx.pool.metrics,
    topic: ctx.topic,
    server: () => requireServer(ctx),
    storage: () => requireStorage(ctx),
    device: (who: Player) => requireDevice(ctx, who),
    send: (
      who: Player,
      payload: Message,
      opts: { readonly id?: string; readonly ts?: number } = {}
    ) => sendCommand(ctx, who, payload, opts),
    savedLog: () => readLog().loadEventsAfter(ctx.topic, 0),
    state: () => readCrashGame(requireServer(ctx).getCommittedState()),
    ...connectionApi(ctx),
    ...lifecycleApi(ctx),
  };
}

export async function createMatchCrashWorld(topic = MATCH_TOPIC) {
  assert.nonEmptyString(topic, 'crash world requires a topic');
  const { clock, timers } = createHarnessClock({ startMs: START_MS });
  const devices = new Map<Player, DeviceSlot>([
    ['alice', makeDevice('alice')],
    ['bob', makeDevice('bob')],
  ]);
  const ctx: WorldCtx = {
    topic,
    kv: new TransactionalKv(),
    clock,
    timers,
    devices,
    pool: makeHolderPool(topic, devices),
    tampers: [],
    wakes: [],
    counters: { key: 0, cmd: 0, wake: 0 },
    storage: null,
    server: null,
    disposeSchedule: () => undefined,
  };
  await openServer(ctx);
  return worldApi(ctx);
}
