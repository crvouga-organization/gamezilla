import type { Run } from '@libs/chess-puzzle-shared-ts/study-run';
import { parseFen } from '@pkgs/chess-rules-shared-ts/fen';
import { parseUci } from '@pkgs/chess-rules-shared-ts/uci';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import {
  jsonKvCodec,
  type KvStateCodec,
} from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { play, type StudyMove } from './study-lines';
import {
  branchNotes,
  isNote,
  type MoveNote,
  type NoteNode,
  type Notes,
} from './study-notes';
import { useStudyStorage } from './study-storage';

const { editPly, indexNotes, notesFor, withNotes, validNotes } = branchNotes;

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
export const MAX_PLIES = 512;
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
