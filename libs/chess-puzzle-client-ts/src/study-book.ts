import type { Run } from '@libs/chess-puzzle-shared-ts/study-run';
import { parseFen } from '@pkgs/chess-rules-shared-ts/fen';
import { parseUci } from '@pkgs/chess-rules-shared-ts/uci';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState, useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createSignal } from 'solid-js';
import { play, type StudyMove } from './study-lines';

export type StudyPath = Pick<PracticeLine, 'position' | 'actions'>;
export type Entry = StudyPath & {
  readonly result: 'branch' | 'retry' | 'solved';
};
const LIMIT = 48;
export const MAX_PLIES = 512;

function isEntry(value: unknown): value is Entry {
  if (
    !value ||
    typeof value !== 'object' ||
    !('result' in value) ||
    !('position' in value) ||
    !('actions' in value)
  )
    return false;
  const { position, actions, result } = value;
  return (
    (result === 'branch' || result === 'retry' || result === 'solved') &&
    validPosition(position) &&
    validActions(actions)
  );
}
function validPosition(position: unknown) {
  return (
    typeof position === 'string' &&
    position.length <= 128 &&
    parseFen(position).ok
  );
}
function validActions(actions: unknown) {
  return (
    Array.isArray(actions) &&
    actions.length > 0 &&
    actions.length <= MAX_PLIES &&
    actions.every(
      (a: unknown) =>
        typeof a === 'string' && a.length <= 5 && parseUci(a) !== null
    )
  );
}

export function isBook(value: unknown): value is readonly Entry[] {
  return Array.isArray(value) && value.length <= LIMIT && value.every(isEntry);
}

export function sameLine(a: StudyPath, b: StudyPath): boolean {
  return (
    a.position === b.position && a.actions.join(' ') === b.actions.join(' ')
  );
}

function startsWith(path: StudyPath, prefix: StudyPath): boolean {
  return (
    path.position === prefix.position &&
    prefix.actions.every((action, i) => path.actions[i] === action)
  );
}

export function remember(
  book: readonly Entry[],
  entry: Entry
): readonly Entry[] {
  if (
    entry.result === 'branch' &&
    book.some((item) => item.result === 'branch' && startsWith(item, entry))
  )
    return book;
  const keep = book.filter((item) => {
    if (entry.result === 'branch')
      return item.result !== 'branch' || !startsWith(entry, item);
    return item.result === 'branch' || !sameLine(item, entry);
  });
  const { position, actions, result } = entry;
  return [{ position, actions, result }, ...keep].slice(0, LIMIT);
}

export function continuations(
  book: readonly Entry[],
  path: StudyPath,
  fen: string
): StudyMove[] {
  const choices = new Set<string>();
  for (const branch of book) {
    if (branch.result !== 'branch' || !startsWith(branch, path)) continue;
    const action = branch.actions[path.actions.length];
    if (action) choices.add(action);
  }
  return [...choices].flatMap((action) => play(fen, action) ?? []);
}

export function useStudyBook() {
  const persistent = useKvOptional() !== undefined;
  const [ready, setReady] = createSignal(!persistent);
  const progress = useProgress();
  const [entries, write] = createKvState<readonly Entry[]>({
    key: asKeyword('chess.study/lines-v1'),
    default: [],
    codec: jsonKvCodec(asKeyword('chess.study/entries'), isBook),
    onHydrated: () => setReady(true),
  });
  function save(entry: Entry) {
    const current = entries();
    const next = remember(current, entry);
    if (next !== current) write(next);
  }
  return {
    runs: useRunRecords(),
    progress: progress.read,
    entries,
    ready,
    persistent,
    save,
    recordAttempt: (entry: Entry) => {
      progress.record(entry);
      save(entry);
    },
    remove: (entry: Entry) =>
      write((book) => book.filter((item) => item !== entry)),
    result: (line: StudyPath) =>
      entries().find((item) => item.result !== 'branch' && sameLine(item, line))
        ?.result,
  };
}
export type StudyBook = ReturnType<typeof useStudyBook>;

type Records = {
  timed: number;
  survival: number;
  daily: number;
  streak: number;
};
function valid(value: unknown): value is Records {
  if (
    !value ||
    typeof value !== 'object' ||
    !('timed' in value) ||
    !('survival' in value) ||
    !('daily' in value) ||
    !('streak' in value)
  )
    return false;
  return [value.timed, value.survival, value.daily, value.streak].every(
    (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= -1
  );
}
function useRunRecords() {
  const [best, write] = createKvState<Records>({
    key: asKeyword('chess.study/run-records-v1'),
    default: { timed: 0, survival: 0, daily: -1, streak: 0 },
    codec: jsonKvCodec(asKeyword('chess.study/records'), valid),
  });
  const record = (run: Run) => {
    if (run.correct === 0) return;
    const key = run.mode;
    const score = key === 'daily' ? run.day : run.correct;
    write((old) => ({
      ...old,
      [key]: Math.max(score, old[key]),
      streak: Math.max(run.streak, old.streak),
    }));
  };
  return { best, record };
}

type Progress = StudyPath & {
  readonly clean: number;
  readonly attempts: number;
};
function isProgress(value: unknown): value is readonly Progress[] {
  return (
    Array.isArray(value) && value.length <= LIMIT && value.every(validProgress)
  );
}
function validProgress(value: unknown): value is Progress {
  if (
    !value ||
    typeof value !== 'object' ||
    !('position' in value) ||
    !('actions' in value) ||
    !('clean' in value) ||
    !('attempts' in value)
  )
    return false;
  return (
    validPosition(value.position) &&
    validActions(value.actions) &&
    validCounts(value.clean, value.attempts)
  );
}
function validCounts(clean: unknown, attempts: unknown) {
  return (
    typeof clean === 'number' &&
    typeof attempts === 'number' &&
    Number.isSafeInteger(clean) &&
    Number.isSafeInteger(attempts) &&
    clean >= 0 &&
    clean <= attempts &&
    attempts > 0
  );
}
function useProgress() {
  const [rows, write] = createKvState<readonly Progress[]>({
    key: asKeyword('chess.study/progress-v1'),
    default: [],
    codec: jsonKvCodec(asKeyword('chess.study/progress'), isProgress),
  });
  const read = (line: StudyPath) => rows().find((row) => sameLine(row, line));
  function record(line: Entry) {
    write((previous) => {
      const old = previous.find((row) => sameLine(row, line));
      const updated = {
        position: line.position,
        actions: line.actions,
        clean: (old?.clean ?? 0) + Number(line.result === 'solved'),
        attempts: (old?.attempts ?? 0) + 1,
      };
      return [updated, ...previous.filter((row) => row !== old)].slice(
        0,
        LIMIT
      );
    });
  }
  return { read, record };
}
