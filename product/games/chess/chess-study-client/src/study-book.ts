import { useClock } from '@platform/clock-client/solid';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import {
  jsonKvCodec,
  type KvStateCodec,
} from '@platform/kv-shared/kv-state-codec';
import type { Run } from '@product/chess-puzzle-shared/study-run';
import {
  type Entry,
  isBook,
  LIMIT,
  normalizeSchedule,
  type Outcome,
  type StudyPath,
  startsWith,
  storedStudy,
  type TrainingSide,
  trainLine,
  validLineName,
} from './study-entries';
import { play, type StudyMove } from './study-lines';
import {
  branchNotes,
  isNote,
  type MoveNote,
  type NoteNode,
} from './study-notes';
import { useStudyStorage } from './study-storage';

const { validActions, validPosition, isStoredBook } = storedStudy;
const { editPly, indexNotes, notesFor, withNotes } = branchNotes;

export {
  type Entry,
  isBook,
  LIMIT,
  LINE_NAME_LIMIT,
  MAX_PLIES,
  type StudyPath,
  startsWith,
  type TrainingSide,
  validLineName,
} from './study-entries';

function sharedNotes(book: readonly Entry[], mode: 'store' | 'restore') {
  const index = indexNotes(book);
  if (!index?.size) return book;
  const written = mode === 'store' ? new Set<NoteNode>() : undefined;
  return book.map((line) =>
    line.result === 'branch'
      ? withNotes(line, notesFor(line, index, written))
      : line
  );
}

const entriesKey = asKeyword('chess.study/entries');
const entriesCodec = jsonKvCodec(entriesKey, isStoredBook);
const sharedNoteKey = asKeyword('chess.study/shared-notes');
const LEGACY_LINE_LIMIT = 64;
const studyCodec: KvStateCodec<readonly Entry[]> = {
  encode(book) {
    if (
      book.length < 2 ||
      book.every((line) => line.actions.length <= LEGACY_LINE_LIMIT)
    )
      return entriesCodec.encode(book);
    return {
      ...entriesCodec.encode(sharedNotes(book, 'store')),
      [sharedNoteKey]: true,
    };
  },
  decode(record) {
    const book = entriesCodec.decode(record)?.map(normalizeSchedule);
    return book && record[sharedNoteKey] === true
      ? sharedNotes(book, 'restore')
      : book;
  },
};

export function sameLine(a: StudyPath, b: StudyPath): boolean {
  return a.actions.length === b.actions.length && startsWith(a, b);
}

function insert(book: readonly Entry[], entry: Entry): readonly Entry[] {
  if (entry.result === 'branch' && covers(book, entry)) return book;
  const keep = book.filter((item) => {
    if (entry.result === 'branch')
      return item.result !== 'branch' || !startsWith(entry, item);
    return item.result === 'branch' || !sameLine(item, entry);
  });
  const { position, actions, result } = entry;
  return [{ position, actions, result }, ...keep].slice(0, LIMIT);
}

function retainNames(book: readonly Entry[], next: readonly Entry[]) {
  const named = book.filter((item) => item.lineName && !next.includes(item));
  if (!named.length) return next;
  return next.map((item) => {
    if (item.result !== 'branch') return item;
    const index = named.findIndex((prefix) => startsWith(item, prefix));
    if (index < 0) return item;
    const name = named.splice(index, 1)[0]?.lineName;
    return name ? { ...item, lineName: name } : item;
  });
}

function combine(book: readonly Entry[], lines: readonly Entry[]) {
  const index = indexNotes([...book, ...lines]);
  if (!index) return null;
  const inserted = lines.reduceRight<readonly Entry[]>(insert, book);
  const next = retainNames(book, inserted);
  if (!index.size) return next;
  const merged = next.map((entry) =>
    entry.result === 'branch' ? withNotes(entry, notesFor(entry, index)) : entry
  );
  if (
    next === book &&
    merged.every(
      (entry, i) =>
        JSON.stringify(entry.notes) === JSON.stringify(book[i]?.notes)
    )
  )
    return book;
  return merged;
}

export function remember(
  book: readonly Entry[],
  entry: Entry
): readonly Entry[] {
  if (!entry.notes) {
    const inserted = insert(book, entry);
    if (inserted === book || entry.result !== 'branch') return inserted;
    const next = retainNames(book, inserted);
    const index = indexNotes(book);
    if (!index?.size) return next;
    const [first, ...rest] = next;
    return first ? [withNotes(first, notesFor(first, index)), ...rest] : next;
  }
  return combine(book, [entry]) ?? book;
}

function covers(book: readonly Entry[], path: StudyPath) {
  return book.some(
    (item) => item.result === 'branch' && startsWith(item, path)
  );
}

function editNote(book: readonly Entry[], path: StudyPath, note: MoveNote) {
  const ply = path.actions.length;
  if (!ply || !isNote(note)) return book;
  return book.map((entry) => {
    if (entry.result !== 'branch' || !startsWith(entry, path)) return entry;
    return withNotes(entry, editPly(entry.notes, ply, note));
  });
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

function importNames(book: readonly Entry[], lines: readonly Entry[]) {
  let next = book;
  for (const line of lines) {
    if (!line.lineName) continue;
    const index = next.findIndex(
      (item) => item.result === 'branch' && sameLine(item, line)
    );
    const saved = next[index];
    if (saved?.lineName === line.lineName) continue;
    if (!saved || saved.lineName) return null;
    next = next.with(index, { ...saved, lineName: line.lineName });
  }
  return next;
}

export function useStudyBook() {
  const clock = useClock();
  const { write, latestEntries, ...storage } = useStudyStorage(studyCodec);
  const { entries } = storage;
  const progress = useProgress();
  const save = (entry: Entry) => {
    const current = latestEntries();
    const next = remember(current, entry);
    if (next !== current) write(next);
  };
  function importStudy(lines: readonly Entry[]) {
    const current = latestEntries();
    if (!isBook(lines)) return 'invalid';
    const next = combine(current, lines);
    if (!next) return 'conflict';
    if (
      ![...current, ...lines].every((item) =>
        item.result === 'branch' ? covers(next, item) : next.includes(item)
      )
    )
      return 'full';
    const named = importNames(next, lines);
    if (!named) return 'name';
    if (named !== current) write(named);
    return undefined;
  }
  return {
    ...storage,
    importStudy,
    runs: useRunRecords(),
    progress: progress.read,
    save,
    recordAttempt: (entry: Entry) => {
      progress.record(entry);
      save(entry);
    },
    train: (path: StudyPath, side: TrainingSide, status: Outcome) => {
      const current = latestEntries();
      const match = current.find(
        (item) => item.result === 'branch' && sameLine(item, path)
      );
      if (!match) return;
      const updated = trainLine(match, side, status, clock.now());
      if (updated !== match)
        write(current.map((item) => (item === match ? updated : item)));
    },
    annotate: (path: StudyPath, note: MoveNote) =>
      write((book) => editNote(book, path, note)),
    rename: (entry: Entry, name: string) => {
      const lineName = name.trim();
      if (entry.result !== 'branch' || !validLineName(lineName)) return;
      write((book) =>
        book.map((item) => (item === entry ? { ...item, lineName } : item))
      );
    },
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
