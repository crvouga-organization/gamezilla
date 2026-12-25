import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import { parseFen } from '@product/chess-rules-shared/fen';
import { parseUci } from '@product/chess-rules-shared/uci';
import { branchNotes, type Notes } from './study-notes';

const { validNotes } = branchNotes;

export type StudyPath = Pick<PracticeLine, 'position' | 'actions'>;
export type TrainingSide = 'white' | 'black';
export type Outcome = 'mastered' | 'review';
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

export function normalizeSchedule(line: Entry): Entry {
  const white = line.schedule?.white && line.training?.white === 'review';
  const black = line.schedule?.black && line.training?.black === 'review';
  if (!white && !black) return line;
  const { schedule, ...rest } = line;
  const kept = { ...schedule };
  if (white) delete kept.white;
  if (black) delete kept.black;
  return kept.white || kept.black ? { ...rest, schedule: kept } : rest;
}

export function trainLine(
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

export function startsWith(path: StudyPath, prefix: StudyPath): boolean {
  return (
    path.position === prefix.position &&
    prefix.actions.every((action, i) => path.actions[i] === action)
  );
}

export function savedBranches(book: readonly Entry[], position: string) {
  return book.filter(
    (item) => item.result === 'branch' && item.position === position
  );
}

export const storedStudy = { validPosition, validActions, isStoredBook };
