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
};

type StoredVariation = Omit<SavedVariation, 'practice'> & {
  practice?: unknown;
};
type Edit =
  | { kind: 'save'; line: SavedVariation }
  | { kind: 'remove'; line: SavedVariation }
  | {
      kind: 'clean' | 'help';
      line: SavedVariation;
      player: GameSide;
      now: number;
    };
type Failure = 'read' | 'write' | 'full' | 'practice';
const maxLines = 24;
const maxMoves = 128;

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

function normalize({ practice, ...line }: StoredVariation): SavedVariation {
  const saved = readPractice(practice);
  return saved ? { ...line, practice: saved } : line;
}

export function sameVariation(a: SavedVariation, b: SavedVariation) {
  return (
    a.index === b.index &&
    a.before === b.before &&
    a.actions.length === b.actions.length &&
    a.actions.every((action, i) => action === b.actions[i])
  );
}

async function read(kv: Kv, scope: string) {
  const raw = await kv.get(notebookKey(scope));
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

function applyEdit(entries: SavedVariation[], change: Edit) {
  const { line, kind } = change;
  const found = entries.findIndex((item) => sameVariation(item, line));
  const saved = entries[found];
  if (kind === 'save') {
    if (saved) return 'unchanged';
    if (entries.length >= maxLines || line.actions.length > maxMoves)
      return 'full';
    if (!validLine(line)) throw new Error('Invalid variation');
    entries.push(line);
    return 'changed';
  }
  if (!saved) return 'unchanged';
  if (kind === 'remove') {
    entries.splice(found, 1);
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

async function execute(kv: Kv, scope: string, change?: Edit) {
  if (!change) return { entries: (await read(kv, scope)).entries, full: false };
  return deviceTransaction(kv, notebookKey(scope), async (tx) => {
    const { all, entries } = await read(tx, scope);
    const result = applyEdit(entries, change);
    if (result !== 'changed') return { entries, full: result === 'full' };
    if (entries.length) all[scope] = entries;
    else delete all[scope];
    const key = notebookKey(scope);
    if (Object.keys(all).length) await tx.put(key, codec.encode(all));
    else await tx.zap(key);
    return { entries, full: false };
  });
}

function failure(change: Edit | undefined): Failure {
  if (!change) return 'read';
  return 'player' in change ? 'practice' : 'write';
}

export function useAnalysisNotebook(owner: string, record: string) {
  const storage = useKvOptional();
  const kv = owner && record ? storage : undefined;
  const scope = JSON.stringify([owner, record]);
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
      const result = await execute(device, scope, change);
      if (disposed) return;
      setEntries(result.entries);
      setReady(true);
      setError(result.full ? 'full' : null);
      failed = undefined;
    } catch {
      if (disposed) return;
      setError(failure(change));
      failed = change ?? null;
    } finally {
      outstanding--;
      if (!disposed && !outstanding) setPending(false);
    }
  }
  function submit(change?: Edit) {
    if (!kv || disposed) return;
    outstanding++;
    setPending(true);
    setError(null);
    failed = undefined;
    queue =
      outstanding === 1 ? run(kv, change) : queue.then(() => run(kv, change));
  }
  let queue = kv ? run(kv) : Promise.resolve();
  return {
    entries,
    ready,
    pending,
    error,
    retry: () => {
      if (failed !== undefined) submit(failed ?? undefined);
    },
    ...notebookActions(submit),
  };
}

function notebookActions(submit: (change: Edit) => void) {
  const update = (edit: Edit) =>
    submit({
      ...edit,
      line: normalize({ ...edit.line, actions: [...edit.line.actions] }),
    });
  return {
    save: (line: SavedVariation) => update({ kind: 'save', line }),
    remove: (line: SavedVariation) => update({ kind: 'remove', line }),
    record: (
      line: SavedVariation,
      player: GameSide,
      kind: 'clean' | 'help',
      now: number
    ) => update({ kind, line, player, now }),
  };
}
