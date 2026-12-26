import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import entry from '@product/game-puzzle-client/catalogue-decode.actor';
import { catalogueSourceStream } from '@product/game-puzzle-client/catalogue-source-stream';

const HEADER = 'Id,Position,Line';
const SOURCE = {
  name: 'pile file',
  acceptsHeader: (columns: readonly string[]) => columns.join(',') === HEADER,
};

async function drain(stream: ReadableStream<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const part of stream) parts.push(part);
  return new Uint8Array(
    await new Blob(parts.map((part) => new Uint8Array(part))).arrayBuffer()
  );
}

function csvOf(rows: number) {
  const lines = Array.from(
    { length: rows },
    (_, i) => `r${String(i)},fen,m1 m2`
  );
  return new TextEncoder().encode(`${HEADER}\n${lines.join('\n')}\n`);
}

const never = new AbortController().signal;

test('a compressed file is decoded on the device and the plain bytes are what gets staged', async () => {
  const plain = csvOf(60_000);
  const packed = new Uint8Array(Bun.zstdCompressSync(plain));
  expect(packed.byteLength).toBeLessThan(plain.byteLength / 2);
  const file = new File([packed], 'pile_puzzles.csv.zst');
  expect(await drain(catalogueSourceStream(file, SOURCE, never))).toEqual(
    plain
  );
});

test('a plain file passes through byte for byte', async () => {
  const plain = csvOf(5_000);
  const file = new File([plain], 'pile_puzzles.csv');
  expect(await drain(catalogueSourceStream(file, SOURCE, never))).toEqual(
    plain
  );
});

test('a byte order mark and carriage returns on the header are accepted', async () => {
  const plain = new TextEncoder().encode(`\uFEFF${HEADER}\r\na,b,c\r\n`);
  const file = new File([plain], 'a.csv');
  expect(await drain(catalogueSourceStream(file, SOURCE, never))).toEqual(
    plain
  );
});

test('a file with another header is refused before the rest of it is read', async () => {
  const body = new Uint8Array(12 * 1024 * 1024).fill(97);
  const wrong = new File([new TextEncoder().encode('id,fen\n'), body], 'x.csv');
  let slices = 0;
  const slice = wrong.slice.bind(wrong);
  Object.defineProperty(wrong, 'slice', {
    value: (...args: Parameters<File['slice']>) => {
      slices += 1;
      return slice(...args);
    },
  });
  await expect(
    drain(catalogueSourceStream(wrong, SOURCE, never))
  ).rejects.toThrow('Choose a pile file CSV with its original header.');
  expect(slices).toBeLessThanOrEqual(2);
});

test('a header-only file, an empty-looking file and a line without a newline are judged by their first line', async () => {
  const only = new File([new TextEncoder().encode(HEADER)], 'a.csv');
  expect(
    (await drain(catalogueSourceStream(only, SOURCE, never))).byteLength
  ).toBe(HEADER.length);
  const blank = new File([new TextEncoder().encode('\n\n')], 'a.csv');
  await expect(
    drain(catalogueSourceStream(blank, SOURCE, never))
  ).rejects.toThrow('The selected CSV is empty.');
});

test('a file that is not a compressed archive is refused with an error, not staged', async () => {
  const file = new File(
    [new TextEncoder().encode('this is not zstd at all')],
    'a.csv.zst'
  );
  await expect(
    drain(catalogueSourceStream(file, SOURCE, never))
  ).rejects.toThrow();
});

test('stopping aborts the read', async () => {
  const controller = new AbortController();
  const file = new File([csvOf(200_000)], 'a.csv');
  const stream = catalogueSourceStream(file, SOURCE, controller.signal);
  const chunks = stream.values();
  await chunks.next();
  controller.abort(new Error('stopped'));
  await expect(Array.fromAsync(chunks)).rejects.toThrow('stopped');
});

function instrumentHost() {
  const calls = { asks: 0, stops: 0 };
  const remove = installActorHost((name) => {
    expect(name).toBe('catalogue-decode');
    const [client, server] = localPorts();
    entry(server);
    return {
      listen: client.listen,
      post(message) {
        calls.asks++;
        client.post(message);
      },
      close() {
        calls.stops++;
        client.close();
      },
    };
  });
  return { calls, remove };
}

test('a paused upload requests one bounded block and cancellation closes the actor', async () => {
  const { calls, remove } = instrumentHost();
  try {
    const plain = new Uint8Array(16 * 1024 * 1024).fill(97);
    plain.set(new TextEncoder().encode(HEADER + '\n'));
    const file = new File(
      [new Uint8Array(Bun.zstdCompressSync(plain))],
      'pile.zst'
    );
    const reader = catalogueSourceStream(file, SOURCE, never).getReader();
    expect(calls.asks).toBe(0);
    const first = await reader.read();
    expect(first.value?.length).toBe(128 * 1024);
    await Promise.resolve();
    expect(calls.asks).toBe(1);
    await reader.cancel();
    expect(calls.stops).toBe(1);
    expect(calls.asks).toBe(1);
  } finally {
    remove();
  }
});

test('abort during a pending decode rejects the read and stops its actor', async () => {
  const { calls, remove } = instrumentHost();
  try {
    const abort = new AbortController();
    const file = new File(
      [new Uint8Array(Bun.zstdCompressSync(csvOf(500)))],
      'pile.zst'
    );
    const pending = catalogueSourceStream(file, SOURCE, abort.signal)
      .getReader()
      .read();
    await Promise.resolve();
    expect(calls.asks).toBe(1);
    abort.abort(new Error('stopped'));
    await expect(pending).rejects.toThrow('stopped');
    expect(calls.stops).toBe(1);
  } finally {
    remove();
  }
});

test('rejects a truncated final block, an excessive window and a mismatched compressed header', async () => {
  const packed = new Uint8Array(Bun.zstdCompressSync(csvOf(60000)));
  for (const bytes of [
    packed.slice(0, -1),
    new Uint8Array([40, 181, 47, 253, 0, 160, 1, 0, 0]),
    new Uint8Array(Bun.zstdCompressSync('wrong,header\n')),
  ]) {
    await expect(
      drain(catalogueSourceStream(new File([bytes], 'pile.zst'), SOURCE, never))
    ).rejects.toThrow();
  }
});

test('local fallback streams concatenated frames across device slice boundaries', async () => {
  const plain = csvOf(60000);
  const packed = new Uint8Array(Bun.zstdCompressSync(plain));
  const count = Math.ceil(1100000 / packed.length);
  const file = new File(
    Array.from({ length: count }, () => packed),
    'pile.ZST'
  );
  let total = 0;
  for await (const chunk of catalogueSourceStream(file, SOURCE, never)) {
    expect(chunk.length).toBeLessThanOrEqual(128 * 1024);
    total += chunk.length;
  }
  expect(total).toBe(plain.length * count);
});
