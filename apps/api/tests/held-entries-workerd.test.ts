// @io-wall-ok network
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const REPO_ROOT = join(PACKAGE_DIR, '..', '..');
const SOCKET_ATTACHMENT_SRC = join(
  REPO_ROOT,
  'platform/room/room-adapter-durable-object-shared/src/socket-attachment.ts'
);
const PLAIN_DEEP_EQUAL_SRC = join(
  REPO_ROOT,
  'platform/room/room-shared/src/plain-deep-equal.ts'
);
const MAX_HELD_BYTES = 12_000;
const MAX_ATTACHMENT_BYTES = 16_384;
const START_MS = 1_800_000_000_000;
const UUID_WHITE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const UUID_BLACK = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const UUID_GAME = '550e8400-e29b-41d4-a716-446655440000';

type TestHeld = {
  readonly after: number;
  readonly entries: readonly Record<string, unknown>[];
};

type ProbeResult = {
  readonly ok: boolean;
  readonly isV2?: boolean;
  readonly isUint8Array?: boolean;
  readonly utf8Bytes?: number;
  readonly sameBytes?: boolean;
  readonly deepEqual?: boolean;
  readonly restoredAfterSecondFetch?: boolean;
  readonly error?: string;
};

type OverheadResult = {
  readonly maxFit: number;
  readonly overhead: number;
  readonly rejected: { readonly ok: boolean; readonly error?: string };
};

type MiniflareInstance = {
  readonly ready: Promise<URL>;
  dispose(): Promise<void>;
};

type MiniflareCtor = new (options: unknown) => MiniflareInstance;

type MiniflareApi = {
  readonly Miniflare: MiniflareCtor;
  readonly convertV4Options: (options: {
    modules: true;
    script: string;
    compatibilityDate: string;
    durableObjects: Record<string, string>;
  }) => unknown;
};

function makeUuidV4(index: number): string {
  const tail = index.toString(16).padStart(12, '0');
  return `7c9e6679-7425-40de-944b-${tail}`;
}

function makeCompactHeld(count: number): TestHeld {
  return {
    after: 1,
    entries: Array.from({ length: count }, (_, idx) => ({
      seq: idx + 2,
      event: {
        type: 'chess-match/mv',
        payload: [
          2,
          idx % 2 === 0 ? 'e2e4' : 'e7e5',
          [300_000 - idx * 1_200, 300_000 - idx * 900, START_MS + idx * 1_500],
        ],
      },
      actor: {
        id: idx % 2 === 0 ? UUID_WHITE : UUID_BLACK,
        clientId: idx % 2 === 0 ? 'client-white' : 'client-black',
      },
      ts: START_MS + idx * 1_500,
      _cid: makeUuidV4(idx + 1),
    })),
  };
}

const BASE_FRIEND_GAME = {
  id: UUID_GAME,
  creator: UUID_WHITE,
  mode: 'vs-human',
  status: 'active',
  white: { kind: 'person', person: UUID_WHITE },
  black: { kind: 'person', person: UUID_BLACK },
  red: { kind: 'closed', person: '' },
  blue: { kind: 'closed', person: '' },
  sides: ['white', 'black'],
  ready: ['white', 'black'],
  minutes: 10,
  increment: 2,
  difficulty: {
    white: 'medium',
    black: 'medium',
    red: 'medium',
    blue: 'medium',
  },
  revision: 2,
  startedAt: START_MS,
  endedAt: null,
  moves: [],
  outcome: '',
  outcomeReason: '',
  drawAcceptedBy: [],
  drawOfferedBy: '',
  declinedOffers: [],
  awaiting: [],
  committed: [],
  standIns: [],
  hadStandIn: false,
} as const;

function makeFriendEntry(idx: number): Record<string, unknown> {
  const isWhite = idx % 2 === 0;
  const fen = `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP${String(1 + (idx % 4))}PPP/RNBQKBNR ${isWhite ? 'b' : 'w'} KQkq - ${String(idx % 20)} ${String(Math.floor(idx / 2) + 1)}`;
  return {
    seq: idx + 11,
    event: {
      type: 'chess-custom-evt/progressed',
      payload: {
        game: {
          ...BASE_FRIEND_GAME,
          turnStartedAt: START_MS + (idx + 1) * 1_500,
          remaining: {
            white: 600_000 - idx * 900,
            black: 600_000 - idx * 700,
            red: 0,
            blue: 0,
          },
          turn: isWhite ? 'black' : 'white',
          fen,
        },
        base: idx,
        moves: [
          { uci: isWhite ? 'g1f3' : 'g8f6', san: isWhite ? 'Nf3' : 'Nf6' },
        ],
        commandId: makeUuidV4(idx + 1),
        reason: '',
      },
    },
    actor: {
      id: isWhite ? UUID_WHITE : UUID_BLACK,
      clientId: isWhite ? 'client-white.c' : 'client-black.c',
    },
    ts: START_MS + (idx + 1) * 1_500,
    _cid: makeUuidV4(idx + 1),
  };
}

function makeFriendHeld(count: number): TestHeld {
  return {
    after: 10,
    entries: Array.from({ length: count }, (_, idx) => makeFriendEntry(idx)),
  };
}

function makeUnicodeHeld(repeat: number): TestHeld {
  return {
    after: 1,
    entries: [
      {
        seq: 2,
        ts: START_MS,
        _cid: makeUuidV4(1),
        actor: { id: UUID_WHITE, clientId: 'client-alice' },
        event: { type: 'chess/moved', payload: { note: '♟'.repeat(repeat) } },
      },
    ],
  };
}

function makeBaseAttachment() {
  return {
    connId: 'conn-alice',
    identityRaw: UUID_WHITE,
    clientId: 'client-alice',
    moduleName: 'chess-match',
    topic: `chess-match:${UUID_GAME}`,
    traceparent: null,
    grants: [],
    keepsEntries: true as const,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseOverheadResult(raw: unknown): OverheadResult {
  if (
    !isRecord(raw) ||
    typeof raw['maxFit'] !== 'number' ||
    typeof raw['overhead'] !== 'number' ||
    !isRecord(raw['rejected']) ||
    typeof raw['rejected']['ok'] !== 'boolean'
  ) {
    throw new Error('unexpected overhead probe response');
  }
  const err = raw['rejected']['error'];
  return {
    maxFit: raw['maxFit'],
    overhead: raw['overhead'],
    rejected: {
      ok: raw['rejected']['ok'],
      ...(typeof err === 'string' ? { error: err } : {}),
    },
  };
}

function parseProbeResult(raw: unknown): ProbeResult {
  if (!isRecord(raw) || typeof raw['ok'] !== 'boolean') {
    throw new Error('unexpected probe response');
  }
  return {
    ok: raw['ok'],
    ...(typeof raw['isV2'] === 'boolean' ? { isV2: raw['isV2'] } : {}),
    ...(typeof raw['isUint8Array'] === 'boolean'
      ? { isUint8Array: raw['isUint8Array'] }
      : {}),
    ...(typeof raw['utf8Bytes'] === 'number'
      ? { utf8Bytes: raw['utf8Bytes'] }
      : {}),
    ...(typeof raw['sameBytes'] === 'boolean'
      ? { sameBytes: raw['sameBytes'] }
      : {}),
    ...(typeof raw['deepEqual'] === 'boolean'
      ? { deepEqual: raw['deepEqual'] }
      : {}),
    ...(typeof raw['restoredAfterSecondFetch'] === 'boolean'
      ? { restoredAfterSecondFetch: raw['restoredAfterSecondFetch'] }
      : {}),
    ...(typeof raw['error'] === 'string' ? { error: raw['error'] } : {}),
  };
}

function isMiniflareCtor(value: unknown): value is MiniflareCtor {
  return typeof value === 'function';
}

function isCallable(
  value: unknown
): value is (...args: readonly unknown[]) => unknown {
  return typeof value === 'function';
}

function loadMiniflare(): MiniflareApi {
  const pkgReq = createRequire(join(PACKAGE_DIR, 'package.json'));
  const wranglerPkg = pkgReq.resolve('wrangler/package.json');
  const mod: unknown = createRequire(wranglerPkg)('miniflare');
  if (
    !isRecord(mod) ||
    !isMiniflareCtor(mod['Miniflare']) ||
    !isCallable(mod['convertV4MiniflareOptions'])
  ) {
    throw new Error(
      'miniflare did not export Miniflare and convertV4MiniflareOptions'
    );
  }
  const convert = mod['convertV4MiniflareOptions'];
  return {
    Miniflare: mod['Miniflare'],
    convertV4Options: (options) => convert(options),
  };
}

const WORKER_HELPERS_SOURCE = `
function bytesEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function probeRawBytes(ws, length) {
  try {
    ws.serializeAttachment({ ...BASE, held: { v: 2, bytes: new Uint8Array(length) } });
    return { ok: true, length };
  } catch (err) {
    return { ok: false, length, error: String(err) };
  }
}

function findMaxRawBytes(ws, lo, hi) {
  let left = lo;
  let right = hi;
  for (let step = 0; step < 20 && left < right; step += 1) {
    const mid = Math.ceil((left + right) / 2);
    if (probeRawBytes(ws, mid).ok) left = mid;
    else right = mid - 1;
  }
  return left;
}
`;

const WORKER_DO_SOURCE = `
export class HeldAttachmentObject {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/overhead') {
      const [, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server, ['overhead']);
      const maxFit = findMaxRawBytes(server, 15_000, 16_384);
      const rejected = probeRawBytes(server, maxFit + 1);
      server.close(1000, 'done');
      return Response.json({ maxFit, overhead: 16_384 - maxFit, rejected });
    }
    const name = url.searchParams.get('case') ?? '';
    const held = CASES[name];
    if (held === undefined) {
      return Response.json({ ok: false, error: 'unknown case' }, { status: 400 });
    }
    const expectedBytes = encodeHeldEntriesV2(held);
    if (url.pathname === '/restore') {
      const socket = this.ctx.getWebSockets(name)[0];
      if (!socket) {
        return Response.json({ ok: false, error: 'socket missing' }, { status: 404 });
      }
      const raw = socket.deserializeAttachment();
      const rawHeld = raw && typeof raw === 'object' ? raw.held : undefined;
      const restored = readRoomSocketAttachment(socket);
      const sameBytes =
        isHeldEntriesV2(rawHeld) && bytesEqual(rawHeld.bytes, expectedBytes);
      const result = {
        ok: true,
        isV2: isHeldEntriesV2(rawHeld),
        isUint8Array: rawHeld?.bytes instanceof Uint8Array,
        utf8Bytes: expectedBytes.byteLength,
        sameBytes,
        deepEqual: plainDeepEqual(restored?.held, held),
      };
      socket.close(1000, 'done');
      return Response.json(result);
    }
    const [, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [name]);
    try {
      writeRoomSocketAttachment(server, { ...BASE, held });
    } catch (err) {
      server.close(1000, 'done');
      return Response.json({
        ok: false,
        utf8Bytes: expectedBytes.byteLength,
        error: String(err),
      });
    }
    const raw = server.deserializeAttachment();
    const rawHeld = raw && typeof raw === 'object' ? raw.held : undefined;
    const decoded = isHeldEntriesV2(rawHeld)
      ? decodeHeldEntriesV2(rawHeld.bytes)
      : null;
    if (name === 'oversized') server.close(1000, 'done');
    return Response.json({
      ok: true,
      isV2: isHeldEntriesV2(rawHeld),
      isUint8Array: rawHeld?.bytes instanceof Uint8Array,
      utf8Bytes: expectedBytes.byteLength,
      sameBytes:
        isHeldEntriesV2(rawHeld) && bytesEqual(rawHeld.bytes, expectedBytes),
      deepEqual: plainDeepEqual(decoded, held),
    });
  }
}

export default {
  async fetch(request, env) {
    const name = new URL(request.url).searchParams.get('case') ?? 'overhead';
    const id = env.HELD_TEST.idFromName(name);
    return env.HELD_TEST.get(id).fetch(request);
  },
};
`;

function buildWorkerSource(cases: Readonly<Record<string, TestHeld>>): string {
  return `
import {
  decodeHeldEntriesV2,
  encodeHeldEntriesV2,
  isHeldEntriesV2,
  readRoomSocketAttachment,
  writeRoomSocketAttachment,
} from ${JSON.stringify(SOCKET_ATTACHMENT_SRC)};
import { plainDeepEqual } from ${JSON.stringify(PLAIN_DEEP_EQUAL_SRC)};

const BASE = ${JSON.stringify(makeBaseAttachment())};
const CASES = ${JSON.stringify(cases)};
${WORKER_HELPERS_SOURCE}
${WORKER_DO_SOURCE}
`;
}

async function bundleWorker(
  cases: Readonly<Record<string, TestHeld>>
): Promise<{ readonly outDir: string; readonly script: string }> {
  const cacheDir = join(PACKAGE_DIR, '.cache');
  mkdirSync(cacheDir, { recursive: true });
  const outDir = mkdtempSync(join(cacheDir, 'workerd-held-'));
  const entry = join(outDir, 'worker.ts');
  writeFileSync(entry, buildWorkerSource(cases));
  const built = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'esm',
  });
  if (!built.success) {
    removeTree(outDir, { whenLocked: 'leave' });
    throw new Error(built.logs.map(String).join('\n'));
  }
  const output = built.outputs[0];
  if (output === undefined) {
    removeTree(outDir, { whenLocked: 'leave' });
    throw new Error('Bun.build produced no output');
  }
  return { outDir, script: await output.text() };
}

async function verifyWorkerdCase(
  baseUrl: URL,
  name: string,
  overhead: number
): Promise<void> {
  const writeRes = await fetch(new URL(`/probe?case=${name}`, baseUrl));
  const written = parseProbeResult(await writeRes.json());
  expect(written.ok).toBe(true);
  expect(written.isV2).toBe(true);
  expect(written.isUint8Array).toBe(true);
  expect(written.sameBytes).toBe(true);
  expect(written.deepEqual).toBe(true);
  const utf8Bytes = written.utf8Bytes ?? Number.POSITIVE_INFINITY;
  expect(utf8Bytes).toBeLessThan(MAX_HELD_BYTES);
  expect(utf8Bytes + overhead).toBeLessThan(MAX_ATTACHMENT_BYTES);

  const restoreRes = await fetch(new URL(`/restore?case=${name}`, baseUrl));
  const restored = parseProbeResult(await restoreRes.json());
  expect(restored).toMatchObject({
    ok: true,
    isV2: true,
    isUint8Array: true,
    utf8Bytes,
    sameBytes: true,
    deepEqual: true,
  });
  process.stdout.write(
    `workerd ${name}: utf8=${String(utf8Bytes)} B, total=${String(utf8Bytes + overhead)} B (overhead=${String(overhead)} B, cap=${String(MAX_ATTACHMENT_BYTES)} B)\n`
  );
}

test('real workerd serializes HeldEntriesV2 Uint8Array at 70 and 120 plies and non-Latin-1 under 16,384 B', async () => {
  const cases: Readonly<Record<string, TestHeld>> = {
    'compact-70': makeCompactHeld(70),
    'compact-120': makeCompactHeld(120),
    'friend-70': makeFriendHeld(70),
    'friend-120': makeFriendHeld(120),
    'unicode-3000': makeUnicodeHeld(3_000),
    oversized: makeUnicodeHeld(6_000),
  };
  const { outDir, script } = await bundleWorker(cases);
  const { Miniflare, convertV4Options } = loadMiniflare();
  const mf = new Miniflare(
    convertV4Options({
      modules: true,
      script,
      compatibilityDate: '2026-05-07',
      durableObjects: { HELD_TEST: 'HeldAttachmentObject' },
    })
  );
  try {
    const baseUrl = await mf.ready;
    const overheadRes = await fetch(new URL('/overhead', baseUrl));
    const overheadBody = parseOverheadResult(await overheadRes.json());
    expect(overheadBody.rejected.ok).toBe(false);
    expect(overheadBody.overhead).toBeGreaterThan(0);
    expect(overheadBody.overhead).toBeLessThan(1_024);

    for (const name of [
      'compact-70',
      'compact-120',
      'friend-70',
      'friend-120',
      'unicode-3000',
    ]) {
      await verifyWorkerdCase(baseUrl, name, overheadBody.overhead);
    }

    const oversizedRes = await fetch(new URL('/probe?case=oversized', baseUrl));
    const oversizedBody = parseProbeResult(await oversizedRes.json());
    expect(oversizedBody.ok).toBe(false);
    expect(oversizedBody.utf8Bytes).toBeGreaterThan(MAX_ATTACHMENT_BYTES);
  } finally {
    await mf.dispose();
    removeTree(outDir, { whenLocked: 'leave' });
  }
}, 60_000);
