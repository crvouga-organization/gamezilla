import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import {
  type CoalescedWriteStream,
  coalesceSocketWrites,
} from '@pkgs/sql-client-postgres-server-ts/coalesce-socket-writes';
import { createPgClientSession } from '@pkgs/sql-client-postgres-server-ts/pg-client-session';

const require = createRequire(import.meta.url);

type PgQuery = {
  submit(connection: unknown): Error | null;
};

type PgQueryConstructor = new (
  text: string,
  values: readonly unknown[]
) => PgQuery;

type PgConnectionConstructor = new (config: {
  readonly stream: CoalescedWriteStream;
}) => unknown;

function isQueryConstructor(value: unknown): value is PgQueryConstructor {
  return typeof value === 'function';
}

function isConnectionConstructor(
  value: unknown
): value is PgConnectionConstructor {
  return typeof value === 'function';
}

function loadProtocol(): {
  readonly Query: PgQueryConstructor;
  readonly Connection: PgConnectionConstructor;
} {
  const queryExport: unknown = require('pg/lib/query');
  const connectionExport: unknown = require('pg/lib/connection');
  if (
    !isQueryConstructor(queryExport) ||
    !isConnectionConstructor(connectionExport)
  ) {
    throw new Error('pg query protocol exports are missing');
  }
  return { Query: queryExport, Connection: connectionExport };
}

const { Query, Connection } = loadProtocol();

const STATEMENT = 'SELECT $1::text AS alive';
const VALUES = ['ok'] as const;

function recordingStream(): CoalescedWriteStream & {
  readonly packets: () => readonly Uint8Array[];
  writable: boolean;
} {
  const packets: Uint8Array[] = [];
  return {
    packets: () => packets,
    writable: true,
    write(data: Uint8Array | string) {
      packets.push(
        typeof data === 'string' ? Buffer.from(data) : Buffer.from(data)
      );
      return true;
    },
  };
}

function submit(stream: CoalescedWriteStream): void {
  const error = new Query(STATEMENT, VALUES).submit(new Connection({ stream }));
  expect(error).toBeNull();
}

function sessionOver(stream: CoalescedWriteStream): void {
  createPgClientSession({
    connection: { stream },
    connect: () => Promise.resolve(undefined),
    end: () => Promise.resolve(undefined),
    on: () => undefined,
    query: () =>
      Promise.reject(new Error('No query expected during socket setup')),
  });
}

test('a parameterized statement on a socket without cork is several protocol writes', () => {
  const stream = recordingStream();
  submit(stream);
  expect(stream.packets().length).toBeGreaterThan(1);
});

test('a request session sends that statement as one socket write with the same bytes', async () => {
  const split = recordingStream();
  submit(split);
  const batched = recordingStream();
  sessionOver(batched);
  submit(batched);
  await Promise.resolve();
  const packets = batched.packets();
  expect(packets).toHaveLength(1);
  const combined = packets[0];
  expect(combined).toBeDefined();
  expect(combined?.length).toBe(
    split.packets().reduce((sum, packet) => sum + packet.length, 0)
  );
  expect(
    Buffer.concat(split.packets()).equals(Buffer.from(combined ?? []))
  ).toBe(true);
});

test('pipelined statements and uncorked writes in the same microtask coalesce into one socket write', async () => {
  const split = recordingStream();
  submit(split);
  submit(split);
  split.write('Q\0\0\0\x0bCOMMIT\0');

  const stream = recordingStream();
  sessionOver(stream);
  submit(stream);
  submit(stream);
  stream.write('Q\0\0\0\x0bCOMMIT\0');
  await Promise.resolve();
  const packets = stream.packets();
  expect(packets).toHaveLength(1);
  expect(
    Buffer.concat(split.packets()).equals(Buffer.from(packets[0] ?? []))
  ).toBe(true);
});

test('back-to-back statements in separate turns stay separate writes', async () => {
  const stream = recordingStream();
  sessionOver(stream);
  submit(stream);
  await Promise.resolve();
  submit(stream);
  await Promise.resolve();
  expect(stream.packets()).toHaveLength(2);
});

test('stream.end flushes pending coalesced writes synchronously before closing', () => {
  const events: string[] = [];
  const stream: CoalescedWriteStream = {
    write(data: Uint8Array | string) {
      events.push(`write:${String(data)}`);
      return true;
    },
    end() {
      events.push('end');
      return stream;
    },
  };
  coalesceSocketWrites(stream);
  stream.write('X');
  stream.end?.();
  expect(events).toEqual(['write:X', 'end']);
});

test('a socket that already batches writes keeps that batching', () => {
  const packets: Uint8Array[] = [];
  let depth = 0;
  const stream = {
    cork: () => {
      depth += 1;
    },
    uncork: () => {
      depth -= 1;
    },
    write(data: Uint8Array | string) {
      packets.push(
        typeof data === 'string' ? Buffer.from(data) : Buffer.from(data)
      );
      return true;
    },
    packets: () => packets,
  };
  const cork = stream.cork;
  coalesceSocketWrites(stream);
  expect(stream.cork).toBe(cork);
  stream.cork();
  stream.write('kept');
  expect(packets).toHaveLength(1);
  stream.uncork();
  expect(depth).toBe(0);
});
