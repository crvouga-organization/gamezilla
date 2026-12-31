// @io-wall-ok network
import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { WebSocketRoomTransport } from '@platform/room-adapter-web-shared/websocket-transport';
import { Socket } from './reference-websocket';

function createConnectTimeoutRig(connectTimeoutMs = 10_000) {
  const original = globalThis.WebSocket;
  const globals: { WebSocket: unknown } = globalThis;
  globals.WebSocket = Socket;
  Socket.instances = [];
  const time = createHarnessClock();
  const events: string[] = [];
  const transport = new WebSocketRoomTransport({
    url: 'ws://room.example/api/room?topic=space%3A1',
    connectTimeoutMs,
    reconnectBaseMs: 500,
    reconnectJitterMs: 0,
    timers: time.timers,
    clock: time.clock,
    onRoundTrip: () => {},
    random: () => 0,
  });
  transport.onHandlers({
    onOpen: () => events.push('open'),
    onClose: () => events.push('close'),
  });
  return {
    ...time,
    events,
    transport,
    dispose: () => {
      transport.destroy();
      globalThis.WebSocket = original;
    },
  };
}

test('stalled connecting socket times out and reconnects instead of hanging forever', async () => {
  const rig = createConnectTimeoutRig(10_000);
  try {
    rig.transport.connect();
    await Promise.resolve();
    const first = present(Socket.instances[0], 'Socket.instances[0]');

    rig.clock.advance(9_999);
    expect(rig.events).toEqual([]);
    expect(Socket.instances).toHaveLength(1);

    rig.clock.advance(1);
    expect(rig.events).toEqual(['close']);
    expect(first.closes).toEqual([]);

    rig.clock.advance(500);
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);

    const second = present(Socket.instances[1], 'Socket.instances[1]');
    second.open();
    expect(rig.events).toEqual(['close', 'open']);
    expect(rig.clock.pendingOneShotCount()).toBe(0);

    first.open();
    expect(first.closes).toEqual([Socket.OPEN]);
    expect(rig.events).toEqual(['close', 'open']);
  } finally {
    rig.dispose();
  }
});

test('opening before connectTimeoutMs cancels the connect timer and delivers messages', async () => {
  const rig = createConnectTimeoutRig(10_000);
  try {
    const received: unknown[] = [];
    rig.transport.subscribe((message) => received.push(message));
    rig.transport.connect();
    await Promise.resolve();
    const first = present(Socket.instances[0], 'Socket.instances[0]');

    rig.clock.advance(1_000);
    first.open();
    expect(rig.events).toEqual(['open']);
    expect(rig.clock.pendingOneShotCount()).toBe(0);

    first.onmessage?.({
      data: JSON.stringify({ kind: 'welcome', lastSeq: 0 }),
    });
    expect(received).toEqual([{ kind: 'welcome', lastSeq: 0 }]);

    rig.clock.advance(10_000);
    expect(rig.events).toEqual(['open']);
    expect(Socket.instances).toHaveLength(1);
  } finally {
    rig.dispose();
  }
});

test('closing during handshake clears the connect timer and schedules reconnect', async () => {
  const rig = createConnectTimeoutRig(10_000);
  try {
    rig.transport.connect();
    await Promise.resolve();
    const first = present(Socket.instances[0], 'Socket.instances[0]');

    rig.clock.advance(1_000);
    first.onclose?.();
    expect(rig.events).toEqual(['close']);
    expect(rig.clock.pendingOneShotCount()).toBe(1);

    rig.clock.advance(500);
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);
    present(Socket.instances[1], 'Socket.instances[1]').open();
    expect(rig.clock.pendingOneShotCount()).toBe(0);
  } finally {
    rig.dispose();
  }
});

test('reconnect uses full-scale equal jitter and keeps backoff across disconnected probes', async () => {
  const original = globalThis.WebSocket;
  const globals: { WebSocket: unknown } = globalThis;
  globals.WebSocket = Socket;
  Socket.instances = [];
  const time = createHarnessClock();
  const transport = new WebSocketRoomTransport({
    url: 'ws://room.example/api/room?topic=space%3A1',
    reconnectBaseMs: 1_000,
    reconnectMaxMs: 30_000,
    reconnectJitterMs: 250,
    timers: time.timers,
    clock: time.clock,
    onRoundTrip: () => {},
    random: () => 0,
  });
  try {
    transport.connect();
    await Promise.resolve();
    const first = present(Socket.instances[0], 'Socket.instances[0]');
    first.onclose?.();
    time.clock.advance(499);
    expect(Socket.instances).toHaveLength(1);
    time.clock.advance(1);
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);

    const second = present(Socket.instances[1], 'Socket.instances[1]');
    second.onclose?.();
    transport.probeLiveness();
    expect(Socket.instances).toHaveLength(2);
    time.clock.advance(999);
    expect(Socket.instances).toHaveLength(2);
    time.clock.advance(1);
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(3);
  } finally {
    transport.destroy();
    globalThis.WebSocket = original;
  }
});

test('reconnect opens a fresh socket while active and is a no-op after destroy', async () => {
  const rig = createConnectTimeoutRig(10_000);
  try {
    rig.transport.connect();
    await Promise.resolve();
    const first = present(Socket.instances[0], 'Socket.instances[0]');
    first.open();
    expect(Socket.instances).toHaveLength(1);

    rig.transport.reconnect();
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);
    expect(first.closes).toEqual([Socket.OPEN]);

    rig.transport.destroy();
    rig.transport.reconnect();
    await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);
  } finally {
    rig.dispose();
  }
});
