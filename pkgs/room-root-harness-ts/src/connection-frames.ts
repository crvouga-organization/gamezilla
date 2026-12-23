import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { FlowKey } from '@pkgs/harness-root-shared-ts/network-state';
import { isPlainRecord } from '@pkgs/message-shared-ts/message';

type ConnectionFrame = {
  readonly lane: FlowKey;
  readonly connection: number;
  readonly order: number;
  readonly payload: unknown;
};

type Lane = {
  readonly connection: number;
  readonly sentAt: Map<number, number>;
  readonly early: Map<number, unknown>;
  sent: number;
  delivered: number;
};

export type ConnectionFrames = {
  readonly open: (lane: FlowKey) => void;
  readonly close: (lane: FlowKey) => void;
  readonly send: (lane: FlowKey, payload: unknown) => unknown;
  readonly receive: (frame: unknown) => readonly unknown[];
  readonly undeliveredSince: (lane: FlowKey) => number | null;
};

function isConnectionFrame(value: unknown): value is ConnectionFrame {
  return (
    isPlainRecord(value) &&
    typeof value['lane'] === 'string' &&
    typeof value['connection'] === 'number' &&
    typeof value['order'] === 'number' &&
    'payload' in value
  );
}

function takeInOrder(lane: Lane): readonly unknown[] {
  const ready: unknown[] = [];
  const waiting = lane.early.size;
  for (let taken = 0; taken < waiting; taken += 1) {
    const next = lane.delivered + 1;
    if (!lane.early.has(next)) return ready;
    ready.push(lane.early.get(next));
    lane.early.delete(next);
    lane.sentAt.delete(next);
    lane.delivered = next;
  }
  return ready;
}

export function createConnectionFrames(now: () => number): ConnectionFrames {
  const lanes = new Map<FlowKey, Lane>();
  let connections = 0;
  return {
    open(lane) {
      connections += 1;
      lanes.set(lane, {
        connection: connections,
        sentAt: new Map(),
        early: new Map(),
        sent: 0,
        delivered: 0,
      });
    },
    close(lane) {
      lanes.delete(lane);
    },
    send(key, payload) {
      const lane = lanes.get(key);
      if (lane === undefined)
        return { lane: key, connection: 0, order: 0, payload };
      lane.sent += 1;
      lane.sentAt.set(lane.sent, now());
      return {
        lane: key,
        connection: lane.connection,
        order: lane.sent,
        payload,
      };
    },
    receive(frame) {
      assert.ok(isConnectionFrame(frame), 'a room socket carries frames only');
      const lane = lanes.get(frame.lane);
      if (lane === undefined || lane.connection !== frame.connection) return [];
      if (frame.order <= lane.delivered) return [];
      lane.early.set(frame.order, frame.payload);
      return takeInOrder(lane);
    },
    undeliveredSince(key) {
      const [oldest] = lanes.get(key)?.sentAt.values() ?? [];
      return oldest ?? null;
    },
  };
}
