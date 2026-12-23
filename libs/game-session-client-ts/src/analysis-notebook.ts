import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceTransaction } from '@pkgs/kv-root-client-ts/device-transaction';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import {
  GAME_SIDES,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { createSignal, onCleanup } from 'solid-js';
import { nextReview, type Practice, readPractice } from './notebook-schedule';

export type SavedVariation = {
  readonly index: number;
  readonly before: string;
  readonly actions: readonly string[];
  readonly practice?: Practice;
  readonly notes?: Readonly<Record<number, string>>;
};

type StoredVariation = Omit<SavedVariation, 'practice' | 'notes'> & {
  practice?: unknown;
  notes?: unknown;
};
type Edit =
  | { kind: 'save'; line: SavedVariation }
  | { kind: 'remove'; line: SavedVariation }
  | { kind: 'annotate'; line: SavedVariation; ply: number; text: string }
  | {
      kind: 'clean' | 'help';
      line: SavedVariation;
      player: GameSide;
      now: number;
    };
type Failure = 'read' | 'write' | 'full' | 'practice';
const maxLines = 24;
const maxMoves = 128;
export const NOTE_LIMIT = 240;

export function notebookKey(scope: string) {
  let bucket = 0xcbf29ce484222325n;
  for (const char of scope) {
    bucket = BigInt.asUintN(
      64,
      (bucket ^ BigInt(char.codePointAt(0) ?? 0)) * 0x100000001b3n
    );
  }
  return asKeyword(`game.analysis/lines-${bucket.toString(16)}`);
}

const codec = jsonKvCodec<Record<string, unknown>>(
  asKeyword('game.analysis/variations'),
  (value): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
);

function validMoves(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= maxMoves &&
    value.every((move: unknown) => typeof move === 'string' && move.length > 0)
  );
}

function validIndex(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validLine(value: unknown): value is StoredVariation {
  return (
    typeof value === 'object' &&
    value !== null &&
    'index' in value &&
    validIndex(value.index) &&
    'before' in value &&
    typeof value.before === 'string' &&
    value.before.length > 0 &&
    'actions' in value &&
    validMoves(value.actions)
  );
}

function noteText(value: unknown) {
  if (typeof value !== 'string') return;
  const text = value.trim();
  return text.length <= NOTE_LIMIT ? text : undefined;
}

function readNotes(value: unknown, moves: number) {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return;
  const notes: Record<number, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    const ply = Number(key);
    if (!validIndex(ply) || ply > moves || String(ply) !== key) continue;
    const text = noteText(raw);
    if (text) notes[ply] = text;
  }
  return Object.keys(notes).length ? notes : undefined;
}

function normalize({
  practice,
  notes,
  ...line
}: StoredVariation): SavedVariation {
  const saved = readPractice(practice);
  const comments = readNotes(notes, line.actions.length);
  return {
    ...line,
    ...(saved && { practice: saved }),
    ...(comments && { notes: comments }),
  };
}

export function sameVariation(a: SavedVariation, b: SavedVariation) {
  return (
    a.index === b.index &&
    a.before === b.before &&
    a.actions.length === b.actions.length &&
    a.actions.every((action, i) => action === b.actions[i])
  );
}

function notebook(owner: string, record: string) {
  const scope = JSON.stringify([owner, record]);
  return { scope, key: notebookKey(scope) };
}

type Notebook = ReturnType<typeof notebook>;

async function read(kv: Kv, { key, scope }: Notebook) {
  const raw = await kv.get(key);
  const all = raw === null ? {} : codec.decode(raw);
  if (!all) throw new Error('Invalid analysis notebook');
  const saved = Object.hasOwn(all, scope) ? all[scope] : [];
  if (
    !Array.isArray(saved) ||
    saved.length > maxLines ||
    !saved.every(validLine)
  )
    throw new Error('Invalid saved variations');
  const lines = saved.map(normalize);
  const entries = lines.filter(
    (line, i) => lines.findIndex((other) => sameVariation(line, other)) === i
  );
  return { all, entries };
}

export async function readVariations(kv: Kv, owner: string, record: string) {
  return (await read(kv, notebook(owner, record))).entries;
}

function appendLine(entries: SavedVariation[], line: SavedVariation) {
  if (entries.length >= maxLines || line.actions.length > maxMoves)
    return 'full';
  if (!validLine(line)) throw new Error('Invalid variation');
  entries.push(line);
  return 'changed';
}

function applyEdit(entries: SavedVariation[], change: Edit) {
  const { line, kind } = change;
  const found = entries.findIndex((item) => sameVariation(item, line));
  const saved = entries[found];
  if (kind === 'save') return saved ? 'unchanged' : appendLine(entries, line);
  if (!saved) return 'missing';
  if (kind === 'remove') {
    entries.splice(found, 1);
    return 'changed';
  }
  if (kind === 'annotate') {
    if ((saved.notes?.[change.ply] ?? '') === change.text) return 'unchanged';
    entries[found] = normalize({
      ...saved,
      notes: { ...saved.notes, [change.ply]: change.text },
    });
    return 'changed';
  }
  const { player, now } = change;
  if (!GAME_SIDES.includes(player)) return 'unchanged';
  const review = nextReview(saved.practice?.[player], kind, now);
  if (!review) return 'unchanged';
  entries[found] = {
    ...saved,
    practice: { ...saved.practice, [player]: review },
  };
  return 'changed';
}

async function execute(kv: Kv, book: Notebook, change?: Edit) {
  if (!change)
    return { entries: (await read(kv, book)).entries, result: 'read' };
  const { key, scope } = book;
  return deviceTransaction(kv, key, async (tx) => {
    const { all, entries } = await read(tx, book);
    const result = applyEdit(entries, change);
    if (result !== 'changed') return { entries, result };
    const next = entries.length
      ? { ...all, [scope]: entries }
      : Object.fromEntries(
          Object.entries(all).filter(([entryKey]) => entryKey !== scope)
        );
    if (Object.keys(next).length) await tx.put(key, codec.encode(next));
    else await tx.zap(key);
    return { entries, result };
  });
}

function failure(change: Edit | undefined): Failure {
  if (!change) return 'read';
  return 'player' in change ? 'practice' : 'write';
}

export function useAnalysisNotebook(owner: string, record: string) {
  const storage = useKvOptional();
  const kv = owner && record ? storage : undefined;
  const book = notebook(owner, record);
  const [entries, setEntries] = createSignal<readonly SavedVariation[]>([]);
  const [ready, setReady] = createSignal(false);
  const [pending, setPending] = createSignal(Boolean(kv));
  const [error, setError] = createSignal<Failure | null>(null);
  let disposed = false;
  let failed: Edit | null | undefined;
  let outstanding = kv ? 1 : 0;
  onCleanup(() => {
    disposed = true;
  });
  async function run(device: Kv, change?: Edit) {
    try {
      const { entries, result } = await execute(device, book, change);
      if (!disposed) {
        setEntries(entries);
        setReady(true);
        setError(result === 'full' ? 'full' : null);
        failed = undefined;
      }
      return result !== 'missing' && result !== 'full';
    } catch {
      if (disposed) return false;
      setError(failure(change));
      failed = change ?? null;
      return false;
    } finally {
      outstanding--;
      if (!disposed && !outstanding) setPending(false);
    }
  }
  function submit(change?: Edit) {
    if (!kv || disposed) return Promise.resolve(false);
    outstanding++;
    setPending(true);
    setError(null);
    failed = undefined;
    queue =
      outstanding === 1 ? run(kv, change) : queue.then(() => run(kv, change));
    return queue;
  }
  let queue = kv ? run(kv) : Promise.resolve(false);
  const { save, remove, record: practice, annotate } = notebookActions(submit);
  return {
    entries,
    ready,
    pending,
    error,
    retry: () => {
      if (failed !== undefined) void submit(failed ?? undefined);
    },
    save,
    remove,
    record: practice,
    annotate,
  };
}

function notebookActions(submit: (change: Edit) => Promise<boolean>) {
  const update = (edit: Edit) =>
    submit({
      ...edit,
      line: normalize({ ...edit.line, actions: [...edit.line.actions] }),
    });
  return {
    save: (line: SavedVariation) => void update({ kind: 'save', line }),
    remove: (line: SavedVariation) => void update({ kind: 'remove', line }),
    annotate(
      line: SavedVariation,
      ply: number,
      text: string
    ): Promise<boolean> {
      const trimmed = noteText(text);
      if (
        !validLine(line) ||
        !validIndex(ply) ||
        ply > line.actions.length ||
        trimmed === undefined
      )
        return Promise.resolve(false);
      return update({ kind: 'annotate', line, ply, text: trimmed });
    },
    record: (
      line: SavedVariation,
      player: GameSide,
      kind: 'clean' | 'help',
      now: number
    ) => void update({ kind, line, player, now }),
  };
}
