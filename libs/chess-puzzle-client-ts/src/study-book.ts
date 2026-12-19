import { parseFen } from '@pkgs/chess-rules-shared-ts/fen';
import { parseUci } from '@pkgs/chess-rules-shared-ts/uci';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import {
  type KvStateSetter,
  useKvOptional,
} from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import {
  jsonKvCodec,
  type KvStateCodec,
} from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createSignal, onCleanup } from 'solid-js';
import { play, type StudyMove } from './study-lines';
import {
  indexNotes,
  isNote,
  type MoveNote,
  type NoteNode,
  type Notes,
  notesFor,
  validNotes,
  withNotes,
} from './study-notes';

export type StudyPath = Pick<PracticeLine, 'position' | 'actions'>;
export type TrainingSide = 'white' | 'black';
type Outcome = 'mastered' | 'review';
type Training = Readonly<Partial<Record<TrainingSide, Outcome>>>;
export type Entry = StudyPath & {
  readonly training?: Training;
  readonly schedule?: Schedule;
  readonly notes?: Notes;
  readonly lineName?: string;
  readonly result: 'branch' | 'retry' | 'solved';
};
export const LIMIT = 48;
export const MAX_PLIES = 256;
export const LINE_NAME_LIMIT = 60;

export function validLineName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= LINE_NAME_LIMIT &&
    value === value.trim() &&
    !/[\r\n]/.test(value)
  );
}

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
    validPosition(position) &&
    validActions(actions) &&
    validDetails(value, result, actions.length)
  );
}

const INTERVALS = [1, 3, 7, 14, 30] as const;
const DAY = 86_400_000;

type Review = {
  readonly days: (typeof INTERVALS)[number];
  readonly due: number;
};
type Schedule = Readonly<Partial<Record<TrainingSide, Review>>>;

function validReview(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  if (!('days' in value) || !('due' in value)) return false;
  return (
    INTERVALS.some((days) => days === value.days) &&
    typeof value.due === 'number' &&
    Number.isSafeInteger(value.due) &&
    value.due >= 0 &&
    Number.isFinite(new Date(value.due).getTime())
  );
}

function storedSchedule(schedule: unknown, training: Training) {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule))
    return false;
  return Object.entries(schedule).every(
    ([side, review]) =>
      (side === 'white' || side === 'black') &&
      training[side] !== undefined &&
      validReview(review)
  );
}

function normalizeSchedule(line: Entry): Entry {
  const white = line.schedule?.white && line.training?.white === 'review';
  const black = line.schedule?.black && line.training?.black === 'review';
  if (!white && !black) return line;
  const { schedule, ...rest } = line;
  const kept = { ...schedule };
  if (white) delete kept.white;
  if (black) delete kept.black;
  return kept.white || kept.black ? { ...rest, schedule: kept } : rest;
}

function trainLine(
  line: Entry,
  side: TrainingSide,
  status: Outcome,
  now: number
): Entry {
  const training = { ...line.training, [side]: status };
  if (status === 'review') {
    if (line.training?.[side] === status) return line;
    return normalizeSchedule({ ...line, training });
  }
  const prior = line.schedule?.[side];
  if (prior && now < prior.due) return line;
  const days = prior
    ? (INTERVALS[INTERVALS.indexOf(prior.days) + 1] ?? prior.days)
    : 1;
  const due = Math.floor(now) + days * DAY;
  const schedule = { ...line.schedule, [side]: { due, days } };
  return { ...line, training, schedule };
}

function validTraining(value: unknown): value is Training {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([side, status]) =>
        (side === 'white' || side === 'black') &&
        (status === 'mastered' || status === 'review')
    )
  );
}

function validHistory(value: object, result: unknown) {
  if (!('training' in value)) return !('schedule' in value);
  if (result !== 'branch' || !validTraining(value.training)) return false;
  return (
    !('schedule' in value) || storedSchedule(value.schedule, value.training)
  );
}

function validDetails(value: object, result: unknown, plies: number) {
  if (!validHistory(value, result)) return false;
  if (
    'lineName' in value &&
    (result !== 'branch' || !validLineName(value.lineName))
  )
    return false;
  if ('notes' in value)
    return result === 'branch' && validNotes(value.notes, plies);
  return validResult(result);
}

function validResult(result: unknown) {
  return result === 'branch' || result === 'retry' || result === 'solved';
}
function validPosition(position: unknown) {
  return (
    typeof position === 'string' &&
    position.length <= 128 &&
    parseFen(position).ok
  );
}
function validActions(actions: unknown): actions is string[] {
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

function isStoredBook(value: unknown): value is readonly Entry[] {
  return Array.isArray(value) && value.length <= LIMIT && value.every(isEntry);
}

export function isBook(value: unknown): value is readonly Entry[] {
  return (
    isStoredBook(value) &&
    value.every((line) => normalizeSchedule(line) === line)
  );
}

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

export function startsWith(path: StudyPath, prefix: StudyPath): boolean {
  return (
    path.position === prefix.position &&
    prefix.actions.every((action, i) => path.actions[i] === action)
  );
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
    const notes = { ...entry.notes };
    if (note.comment.trim() || note.nags.length) notes[ply] = note;
    else delete notes[ply];
    return withNotes(entry, notes);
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

const studyKey = asKeyword('chess.study/lines-v1');
type Book = readonly Entry[];

function useStudyLoader(kv: Kv | undefined, accept: (book: Book) => void) {
  let loaded = !kv;
  const [ready, setReady] = createSignal(loaded);
  const [loadFailed, setLoadFailed] = createSignal(false);
  let disposed = false;
  let loading = false;
  onCleanup(() => {
    disposed = true;
  });
  async function load() {
    if (!kv || disposed || loading || loaded) return;
    loading = true;
    try {
      const record = await kv.get(studyKey);
      if (disposed) return;
      const book = record === null ? [] : studyCodec.decode(record);
      if (!book) {
        setLoadFailed(true);
        return;
      }
      accept(book);
      loaded = true;
      setLoadFailed(false);
      setReady(true);
    } catch {
      if (!disposed) setLoadFailed(true);
    } finally {
      loading = false;
    }
  }
  queueMicrotask(() => void load());
  return {
    ready,
    loadFailed,
    retryLoad: () => void load(),
    active: () => !disposed && loaded,
  };
}

function useStudyPersistence() {
  const kv = useKvOptional();
  let latest: Book = [];
  const [entries, setEntries] = createSignal(latest);
  const [saveFailed, setSaveFailed] = createSignal(false);
  const accept = (book: Book) => {
    latest = book;
    setEntries(book);
  };
  const { active, ...load } = useStudyLoader(kv, accept);
  let pending: Promise<boolean> | undefined;
  async function save(storage: Kv) {
    try {
      await storage.put(studyKey, studyCodec.encode(latest));
      return true;
    } catch {
      return false;
    }
  }
  const retrySave = () => {
    if (!kv || !active()) return;
    const request = save(kv);
    pending = request;
    void request.then((ok) => {
      if (active() && request === pending) setSaveFailed(!ok);
    });
  };
  const persist: KvStateSetter<Book> = (update) => {
    if (!active()) return;
    const next = typeof update === 'function' ? update(latest) : update;
    if (next === latest) return;
    accept(next);
    retrySave();
  };
  const finish = (exit: () => void, warn: () => void) => {
    const request = pending;
    if (!request) return exit();
    void request.then((ok) => {
      if (!active() || request !== pending) return;
      if (ok) exit();
      else warn();
    });
  };
  return {
    ...load,
    persistent: !!kv,
    entries,
    latestEntries: () => latest,
    persist,
    retrySave,
    saveFailed,
    finish,
  };
}

function useStudyStorage() {
  const { persist, ...storage } = useStudyPersistence();
  const removals: { entry: Entry; index: number }[] = [];
  const [lastRemoved, setLastRemoved] = createSignal<Entry>();
  const write: KvStateSetter<readonly Entry[]> = (update) => {
    removals.length = 0;
    setLastRemoved(undefined);
    persist(update);
  };
  const remove = (entry: Entry) =>
    persist((book) => {
      const index = book.indexOf(entry);
      if (index < 0) return book;
      removals.push({ entry, index });
      setLastRemoved(entry);
      return book.filter((_, i) => i !== index);
    });
  const undoRemoval = () => {
    const last = removals.pop();
    if (!last) return;
    setLastRemoved(removals.at(-1)?.entry);
    persist((book) => [
      ...book.slice(0, last.index),
      last.entry,
      ...book.slice(last.index),
    ]);
  };
  return { write, ...storage, remove, undoRemoval, lastRemoved };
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
  const { write, latestEntries, ...storage } = useStudyStorage();
  const { entries } = storage;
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
    importLines: (lines: readonly Entry[]) => !importStudy(lines),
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
    save: (entry: Entry) => {
      const current = latestEntries();
      const next = remember(current, entry);
      if (next !== current) write(next);
    },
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
