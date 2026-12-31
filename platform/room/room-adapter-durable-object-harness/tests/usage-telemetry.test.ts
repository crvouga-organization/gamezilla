import { afterEach, describe, expect, test } from 'bun:test';
import { context, trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import { emitRoomUsageSummary } from '@platform/room-adapter-durable-object-server/observability';
import {
  countClientCommands,
  hasAttachedModuleSocket,
  RoomUsageTracker,
} from '@platform/room-adapter-durable-object-server/room-usage';
import type {
  DurableObjectInstanceState,
  RoomUsageSummary,
} from '@platform/room-adapter-durable-object-shared/types';
import { AddOne, gameRoomModule } from '@platform/room-harness/game-room';
import { defineRoom } from '@platform/room-shared/module';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  assertRoomModuleName,
  type RoomCommandPayload,
  type RoomEvent,
  type RoomState,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { AlarmKv } from './alarm-kv';
import { whilePairIs } from './dialled-line';
import { fakeHibernatableSocket } from './fake-socket';

const SPACE_NAME = assertRoomModuleName('space');
const PII_KEYS = [
  'userId',
  'actorId',
  'clientId',
  'roomId',
  'topic',
  'payload',
];

const spaceStubModule = defineRoom<
  RoomState,
  RoomCommandPayload,
  RoomEvent,
  string
>({
  name: SPACE_NAME,
  initial: () => ({}),
  decide: () => ({ ok: true, events: [] }),
  reduce: (state) => state,
});

function expectNonPiiSummary(summary: RoomUsageSummary): void {
  const keys = Object.keys(summary).sort();
  expect(keys).toEqual(
    [
      'awakeMs',
      'commandsHandled',
      'connectionsOpened',
      'event',
      'hibernationRestores',
      'moduleName',
      'storageReads',
      'storageWrites',
      'trigger',
    ].sort()
  );
  const raw = JSON.stringify(summary);
  for (const forbidden of PII_KEYS) {
    expect(keys).not.toContain(forbidden);
  }
  expect(raw).not.toContain('alice');
  expect(raw).not.toContain('secret-topic');
  expect(raw).not.toContain('room-123');
}

function makeRoomHarness(
  options: {
    readonly sockets?: WebSocket[];
    readonly summaries?: RoomUsageSummary[];
    readonly startMs?: number;
  } = {}
) {
  const kv = new AlarmKv();
  const { clock } = createHarnessClock({ startMs: options.startMs ?? 1_000 });
  const sockets = options.sockets ?? [];
  const summaries = options.summaries ?? [];
  const waitUntilWork: Promise<unknown>[] = [];
  const state: DurableObjectInstanceState = {
    storage: kv,
    acceptWebSocket: (ws) => {
      if (!sockets.includes(ws)) sockets.push(ws);
    },
    getWebSockets: () => [...sockets],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: (work) => {
      waitUntilWork.push(work);
    },
  };
  let ids = 0;
  const RoomObject = createDurableObjectAdapter({
    modules: [gameRoomModule, spaceStubModule],
    clock,
    createId: () => `id-${String((ids += 1))}`,
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
    onUsageSummary: (summary) => summaries.push(summary),
  });
  return {
    kv,
    clock,
    sockets,
    summaries,
    state,
    RoomObject,
    room: new RoomObject(state, {}),
    drain: () => Promise.all(waitUntilWork.splice(0)),
  };
}

function commandFrame(id: string): string {
  return JSON.stringify({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id,
    ts: 1,
    payload: AddOne({}),
  });
}

describe('room.usage_summary DO telemetry counters', () => {
  afterEach(() => {
    trace.disable();
    context.disable();
  });

  test(
    'tracks upgrades, commands, storage ops, awakeMs, and emits once on last detach',
    async () => {
    const h = makeRoomHarness();
    const ws1 = fakeHibernatableSocket(null);
    const ws2 = fakeHibernatableSocket(null);
    const upgradeUrl = (moduleName: string) =>
      `https://room.internal/room?module=${moduleName}&topic=secret-topic`;
    const open = (ws: WebSocket, actor: string) =>
      whilePairIs(ws, () =>
        h.room.fetch(
          new Request(upgradeUrl(gameRoomModule.name), {
            headers: {
              Upgrade: 'websocket',
              'x-actor-id': actor,
              'x-actor-client-id': `${actor}-client`,
            },
          })
        )
      );

    expect((await open(ws1, 'alice')).status).toBe(101);
    h.clock.advance(20);
    expect((await open(ws2, 'bob')).status).toBe(101);
    await h.room.webSocketMessage?.(ws1, commandFrame('cmd-1'));
    h.clock.advance(15);
    await h.room.webSocketMessage?.(ws2, commandFrame('cmd-2'));
    await h.room.webSocketClose?.(ws1, 1000, 'bye');
    expect(h.summaries).toHaveLength(0);

    await h.room.webSocketClose?.(ws2, 1000, 'bye');
    expect(h.summaries).toHaveLength(1);
    const summary = h.summaries[0];
    expect(summary).toBeDefined();
    if (summary === undefined) return;
    expectNonPiiSummary(summary);
    expect(summary.event).toBe('room.usage_summary');
    expect(summary.moduleName).toBe(gameRoomModule.name);
    expect(summary.trigger).toBe('last_detach');
    expect(summary.connectionsOpened).toBe(2);
    expect(summary.commandsHandled).toBe(2);
    expect(summary.storageReads).toBeGreaterThan(0);
    expect(summary.storageWrites).toBeGreaterThan(0);
    expect(summary.hibernationRestores).toBe(0);
    expect(summary.awakeMs).toBe(0);

    await h.room.webSocketClose?.(ws2, 1000, 'again');
    expect(h.summaries).toHaveLength(1);
  });

  test(
    'separates counters by moduleName and does not emit for still-attached module',
    async () => {
    const h = makeRoomHarness();
    const matchWs = fakeHibernatableSocket(null);
    const spaceWs = fakeHibernatableSocket(null);
    const open = (ws: WebSocket, moduleName: string, actor: string) =>
      whilePairIs(ws, () =>
        h.room.fetch(
          new Request(
            `https://room.internal/room?module=${moduleName}&topic=room-123`,
            {
              headers: {
                Upgrade: 'websocket',
                'x-actor-id': actor,
                'x-actor-client-id': `${actor}-tab`,
              },
            }
          )
        )
      );

    await open(matchWs, gameRoomModule.name, 'alice');
    await open(spaceWs, SPACE_NAME, 'bob');
    await h.room.webSocketMessage?.(matchWs, commandFrame('m-1'));
    await h.room.webSocketClose?.(spaceWs, 1000, 'done');

    expect(h.summaries).toHaveLength(1);
    expect(h.summaries[0]?.moduleName).toBe(SPACE_NAME);
    expect(h.summaries[0]?.connectionsOpened).toBe(1);
    expect(h.summaries[0]?.commandsHandled).toBe(0);

    await h.room.webSocketClose?.(matchWs, 1000, 'done');
    expect(h.summaries).toHaveLength(2);
    expect(h.summaries[1]?.moduleName).toBe(gameRoomModule.name);
    expect(h.summaries[1]?.connectionsOpened).toBe(1);
    expect(h.summaries[1]?.commandsHandled).toBe(1);
  });

  test(
    'counts hibernationRestores once per module per wake and emits once on forgotten',
    async () => {
    const sock1 = fakeHibernatableSocket({
      connId: 'conn-1',
      identityRaw: 'alice',
      clientId: 'c1',
      moduleName: gameRoomModule.name,
      topic: 'room-123',
      traceparent: null,
      grants: [],
    });
    const sock2 = fakeHibernatableSocket({
      connId: 'conn-2',
      identityRaw: 'bob',
      clientId: 'c2',
      moduleName: gameRoomModule.name,
      topic: 'room-123',
      traceparent: null,
      grants: [],
    });
    const h = makeRoomHarness({ sockets: [sock1, sock2] });
    await h.room.webSocketMessage?.(sock1, commandFrame('c-1'));
    const forgetRes = await h.room.fetch(
      new Request(
        `https://room.internal/room-service?module=${gameRoomModule.name}&topic=room-123`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation: 'send',
            commandId: 'srv-last',
            payload: AddOne({}),
            isLast: true,
          }),
        }
      )
    );
    expect(forgetRes.ok).toBe(true);
    expect(h.summaries).toHaveLength(1);
    const summary = h.summaries[0];
    expect(summary).toBeDefined();
    if (summary === undefined) return;
    expectNonPiiSummary(summary);
    expect(summary.trigger).toBe('forgotten');
    expect(summary.hibernationRestores).toBe(1);
    expect(summary.connectionsOpened).toBe(0);
    expect(summary.commandsHandled).toBe(2);
    expect(summary.storageWrites).toBeGreaterThan(0);

    await h.room.webSocketClose?.(sock1, 1000, 'bye');
    await h.room.webSocketClose?.(sock2, 1000, 'bye');
    expect(h.summaries).toHaveLength(1);
  });

  test(
    'wraps KV storage and DO context ops while counting reads and writes',
    async () => {
    const { clock } = createHarnessClock({ startMs: 100 });
    const emitted: RoomUsageSummary[] = [];
    const tracker = new RoomUsageTracker(clock, (s) => emitted.push(s));
    const mod = gameRoomModule.name;

    expect(tracker.emit(mod, 'last_detach')).toBeNull();
    tracker.recordStorageRead(mod, 0);
    tracker.recordStorageWrite(mod, 0);
    tracker.recordCommandHandled(mod, 0);
    tracker.endActive(mod);

    const kv = new AlarmKv();
    const wrapped = tracker.wrapStorage(kv, mod);
    await wrapped.put('a', 1);
    await wrapped.put({});
    await wrapped.put({ b: 2, c: 3 });
    expect(await wrapped.get('a')).toBe(1);
    expect((await wrapped.list()).size).toBe(3);
    expect((await wrapped.list({ prefix: 'none-' })).size).toBe(0);
    await wrapped.delete('b');
    await wrapped.transaction(async (tx) => {
      await tx.put('d', 4);
      await tx.get('d');
      await tx.delete('d');
      await tx.list({ prefix: 'a' });
    });
    await wrapped.setAlarm?.(500);
    expect(await wrapped.getAlarm?.()).toBe(500);
    await wrapped.deleteAlarm?.();
    await wrapped.deleteAll();

    const failingKv = new AlarmKv();
    failingKv.list = () => Promise.reject(new Error('list boom'));
    const failingWrapped = tracker.wrapStorage(failingKv, mod);
    await expect(failingWrapped.list()).rejects.toThrow('list boom');

    const ctxState: DurableObjectInstanceState = {
      storage: kv,
      acceptWebSocket: () => undefined,
      getWebSockets: () => [],
      setWebSocketAutoResponse: () => undefined,
      blockConcurrencyWhile: (fn) => fn(),
      waitUntil: () => undefined,
    };
    const wrappedCtx = tracker.wrapContext(ctxState, mod);
    wrappedCtx.acceptWebSocket(fakeHibernatableSocket(null));
    wrappedCtx.acceptWebSocket(fakeHibernatableSocket(null), ['tag']);
    expect(wrappedCtx.getWebSockets()).toEqual([]);
    expect(wrappedCtx.getWebSockets('tag')).toEqual([]);
    wrappedCtx.setWebSocketAutoResponse?.({});
    expect(await wrappedCtx.blockConcurrencyWhile(async () => 42)).toBe(42);
    wrappedCtx.waitUntil(Promise.resolve());
    expect(hasAttachedModuleSocket(ctxState, new WeakMap(), mod)).toBe(false);

    const summary = tracker.emit(mod, 'last_detach');
    expect(summary).toEqual({
      event: 'room.usage_summary',
      moduleName: mod,
      trigger: 'last_detach',
      storageWrites: 9,
      storageReads: 9,
      connectionsOpened: 0,
      commandsHandled: 0,
      awakeMs: 0,
      hibernationRestores: 0,
    });
    expect(emitted).toEqual([summary]);
    expect(tracker.emit(mod, 'forgotten')).toBeNull();
  });

  test(
    'accumulates overlapping awakeMs, clamps skew, and checkpoints on emit',
    () => {
    const { clock } = createHarnessClock({ startMs: 100 });
    const emitted: RoomUsageSummary[] = [];
    const tracker = new RoomUsageTracker(clock, (s) => emitted.push(s));
    const mod = gameRoomModule.name;

    tracker.beginActive(mod);
    clock.advance(25);
    tracker.beginActive(mod);
    clock.advance(10);
    tracker.endActive(mod);
    clock.advance(15);
    tracker.endActive(mod);
    tracker.recordHibernationRestore(mod, 12);
    tracker.recordHibernationRestore(mod, -5);
    tracker.beginActive(mod);
    clock.advance(8);
    const summary = tracker.emit(mod, 'last_detach');
    tracker.endActive(mod);

    expect(summary).toEqual({
      event: 'room.usage_summary',
      moduleName: mod,
      trigger: 'last_detach',
      storageWrites: 0,
      storageReads: 0,
      connectionsOpened: 0,
      commandsHandled: 0,
      awakeMs: 70,
      hibernationRestores: 2,
    });
    expect(emitted).toEqual([summary]);
  });

  test(
    'emits last_detach when service disconnect removes the final socket',
    async () => {
    const sock = fakeHibernatableSocket({
      connId: 'conn-1',
      identityRaw: 'alice',
      clientId: 'c1',
      moduleName: gameRoomModule.name,
      topic: 'room-123',
      traceparent: null,
      grants: [],
    });
    const h = makeRoomHarness({ sockets: [sock] });
    await h.room.webSocketMessage?.(sock, commandFrame('c-1'));
    const res = await h.room.fetch(
      new Request(
        `https://room.internal/room-service?module=${gameRoomModule.name}&topic=room-123`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ operation: 'disconnect', identity: 'alice' }),
        }
      )
    );
    expect(res.ok).toBe(true);
    expect(h.summaries).toHaveLength(1);
    expect(h.summaries[0]?.trigger).toBe('last_detach');
    expect(h.summaries[0]?.commandsHandled).toBe(1);
    expect(h.summaries[0]?.hibernationRestores).toBe(1);
  });

  test(
    'records hibernationRestores before emitting last_detach on cold close',
    async () => {
      const sock = fakeHibernatableSocket({
        connId: 'conn-cold',
        identityRaw: 'alice',
        clientId: 'c1',
        moduleName: gameRoomModule.name,
        topic: 'room-123',
        traceparent: null,
        grants: [],
      });
      const h = makeRoomHarness({ sockets: [sock] });
      await h.room.webSocketClose?.(sock, 1000, 'bye');
      expect(h.summaries).toHaveLength(1);
      expect(h.summaries[0]?.trigger).toBe('last_detach');
      expect(h.summaries[0]?.hibernationRestores).toBe(1);
      expect(h.summaries[0]?.commandsHandled).toBe(0);
    }
  );

  test(
    'countClientCommands handles command, commands batch, and non-command frames',
    () => {
    expect(countClientCommands(null)).toBe(0);
    expect(countClientCommands([])).toBe(0);
    expect(countClientCommands({ kind: ROOM_WIRE_KIND.sync })).toBe(0);
    expect(countClientCommands({ kind: ROOM_WIRE_KIND.command })).toBe(1);
    expect(
      countClientCommands({ kind: ROOM_WIRE_KIND.commands, commands: [1, 2] })
    ).toBe(2);
    expect(
      countClientCommands({ kind: ROOM_WIRE_KIND.commands, commands: 'bad' })
    ).toBe(0);
  });

  test(
    'emitRoomUsageSummary enforces DbC and emits through default structured log sink',
    async () => {
    const exporter = new InMemorySpanExporter();
    const telemetry = createWorkerTelemetry({
      serviceName: 'room-usage-test',
      serviceVersion: '1',
      environment: 'test',
      buildSha: 'test',
      exporter,
    });
    const valid: RoomUsageSummary = {
      event: 'room.usage_summary',
      moduleName: gameRoomModule.name,
      trigger: 'last_detach',
      storageWrites: 1,
      storageReads: 2,
      connectionsOpened: 1,
      commandsHandled: 1,
      awakeMs: 5,
      hibernationRestores: 0,
    };
    emitRoomUsageSummary(valid);
    expect(() => emitRoomUsageSummary({ ...valid, awakeMs: -1 })).toThrow();
    expect(() =>
      emitRoomUsageSummary({ ...valid, storageWrites: 1.5 })
    ).toThrow();
    await telemetry.forceFlush();
    await telemetry.shutdown();
  });
});
