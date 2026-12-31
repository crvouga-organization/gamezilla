import { assert } from '@platform/assert-shared/singleton';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';

export type PgnReader = {
  pgnHeader: (source: string) => { tags: ReadonlyMap<string, string> } | null;
  standardGame: (
    source: string
  ) => Pick<PracticeLine, 'position' | 'actions'> | null;
  openPgnValidation: () => {
    validate: (source: string, signal: AbortSignal) => Promise<boolean>;
    stop: () => void;
  };
};

export type LocalGame = {
  readonly id: string;
  readonly createdAt: number;
  readonly pgn: string;
};

function finished(pgn: string, result: string | undefined): result is string {
  return (
    !!result &&
    ['1-0', '0-1', '1/2-1/2'].includes(result) &&
    pgn.trimEnd().endsWith(' ' + result)
  );
}

function gameHeader(reader: PgnReader, pgn: string) {
  if (pgn.length > 32768) return 'invalid';
  const tags = reader.pgnHeader(pgn)?.tags;
  const variant = tags?.get('Variant');
  if (variant && variant !== 'Standard') return 'unsupported';
  const site = tags?.get('Site') ?? '';
  const id = /^https:\/\/lichess\.org\/(?:game\/)?([a-zA-Z0-9]{8})$/.exec(
    site
  )?.[1];
  const white = tags?.get('White');
  const black = tags?.get('Black');
  const result = tags?.get('Result');
  if (!id || !white || !black || !finished(pgn, result) || tags?.has('FEN'))
    return 'invalid';
  return { id, white, black, result };
}

export function parseLichessGame(reader: PgnReader, pgn: string) {
  const header = gameHeader(reader, pgn);
  if (typeof header === 'string') return header;
  const line = reader.standardGame(pgn);
  return line ? { ...header, line } : 'invalid';
}

function validDate(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 8.64e15
  );
}

export function isCopy(value: unknown): value is LocalGame {
  return (
    !!value &&
    typeof value === 'object' &&
    'pgn' in value &&
    typeof value.pgn === 'string' &&
    'createdAt' in value &&
    validDate(value.createdAt) &&
    'id' in value &&
    typeof value.id === 'string'
  );
}

function parseRecord(
  reader: PgnReader,
  text: string
): LocalGame | 'unsupported' | 'invalid' {
  let row: unknown;
  try {
    row = JSON.parse(text);
  } catch {
    return 'invalid';
  }
  if (!row || typeof row !== 'object' || !('variant' in row)) return 'invalid';
  if (row.variant !== 'standard') return 'unsupported';
  if (!isCopy(row)) return 'invalid';
  const parsed = gameHeader(reader, row.pgn);
  if (typeof parsed === 'string') return parsed;
  if (row.id !== parsed.id) return 'invalid';
  return { id: parsed.id, createdAt: row.createdAt, pgn: row.pgn };
}

type Outcome =
  | 'complete'
  | 'missing'
  | 'unavailable'
  | 'limited'
  | 'interrupted'
  | 'stopped'
  | 'storage'
  | 'busy';
type Counts = {
  added: number;
  duplicates: number;
  unsupported: number;
  invalid: number;
};
export type ImportResult = Counts & { outcome: Outcome };
export type ImportPorts = {
  reader: PgnReader;
  request: (signal: AbortSignal) => Promise<Response>;
  now: () => number;
  cooldown: () => Promise<number>;
  waitUntil: (time: number) => Promise<void>;
  save: (game: LocalGame) => Promise<boolean>;
};

const MAX_RECORD = 131072;

function checkedLine(line: string) {
  if (line.length > MAX_RECORD) throw new Error('Oversized export row');
  return line;
}

async function* chunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (let part = 0; part < 10_000_000; part++) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
    throw new Error('Export too large');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function* records(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const value of chunks(body)) {
    const lines = (pending + decoder.decode(value, { stream: true })).split(
      '\n'
    );
    pending = checkedLine(lines.pop() ?? '');
    for (const line of lines) {
      if (checkedLine(line).trim()) yield line;
    }
  }
  const last = (pending + decoder.decode()).trim();
  if (!last) return;
  if (!last.endsWith('}')) throw new Error('Incomplete export');
  yield last;
}

function retryDeadline(response: Response, now: number) {
  const retry = response.headers.get('Retry-After') ?? '';
  const requested = /^\d+$/.test(retry)
    ? now + Number(retry) * 1000
    : Date.parse(retry);
  return Math.max(now + 60000, Number.isFinite(requested) ? requested : 0);
}

function unavailable(status: number): Outcome {
  if (status === 404) return 'missing';
  if ([401, 403, 410].includes(status)) return 'unavailable';
  return 'interrupted';
}

async function validate(
  reader: PgnReader,
  text: string,
  checker: ReturnType<PgnReader['openPgnValidation']>,
  signal: AbortSignal
) {
  const game = parseRecord(reader, text);
  if (typeof game === 'string') return game;
  return (await checker.validate(game.pgn, signal)) ? game : 'invalid';
}

async function download(ports: ImportPorts, signal: AbortSignal) {
  if ((await ports.cooldown()) > ports.now()) return 'limited';
  if (signal.aborted) return 'stopped';
  let response: Response;
  try {
    response = await ports.request(signal);
  } catch {
    return signal.aborted ? 'stopped' : 'interrupted';
  }
  if (response.ok) return response.body ?? 'interrupted';
  await response.body?.cancel();
  if (response.status !== 429) return unavailable(response.status);
  await ports.waitUntil(retryDeadline(response, ports.now()));
  return 'limited';
}

export async function importLichess(
  ports: ImportPorts,
  signal: AbortSignal,
  progress: (processed: number) => void
): Promise<ImportResult> {
  const counts = { added: 0, duplicates: 0, unsupported: 0, invalid: 0 };
  const finish = (outcome: Outcome): ImportResult => ({ ...counts, outcome });
  let processed = 0;
  let fault: Outcome = 'storage';
  let checker: ReturnType<PgnReader['openPgnValidation']> | undefined;
  try {
    const body = await download(ports, signal);
    if (typeof body === 'string') return finish(body);
    fault = 'interrupted';
    checker = ports.reader.openPgnValidation();
    for await (const text of records(body)) {
      if (signal.aborted) return finish('stopped');
      const game = await validate(ports.reader, text, checker, signal);
      if (signal.aborted) return finish('stopped');
      if (typeof game === 'string') counts[game]++;
      else {
        fault = 'storage';
        const added = await ports.save(game);
        counts[added ? 'added' : 'duplicates']++;
        fault = 'interrupted';
      }
      processed++;
      progress(processed);
    }
  } catch {
    return finish(signal.aborted ? 'stopped' : fault);
  } finally {
    checker?.stop();
  }
  assert.ok(
    processed ===
      counts.added + counts.duplicates + counts.invalid + counts.unsupported,
    'Every complete export record has exactly one outcome'
  );
  return finish(signal.aborted ? 'stopped' : 'complete');
}
