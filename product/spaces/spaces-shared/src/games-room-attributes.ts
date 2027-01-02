import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { isPlainRecord } from '@platform/message-shared/message';

export type SelectedGameId = string | null;

function readSelectedGameId(value: unknown): SelectedGameId {
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export const GAME_HOME_SCREEN = 'choices';

const SCREEN_KEY = /^[a-z][a-z0-9-]{0,63}$/;

export function isGameScreenKey(value: unknown): value is string {
  return typeof value === 'string' && SCREEN_KEY.test(value);
}

function readGameScreen(value: unknown): string {
  return isGameScreenKey(value) ? value : GAME_HOME_SCREEN;
}

const gamesRoomNs = createAttrNamespace('games');

export const GamesRoomAttr = {
  selected: gamesRoomNs.textOrNull('selected', readSelectedGameId),
  screen: gamesRoomNs.text('screen', readGameScreen),
} as const;

export const isLessonKey = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);

export const isTextUpTo = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit;

export const isBoundedText = (value: unknown, limit: number): value is string =>
  isTextUpTo(value, limit) && value.length > 0;

export type LessonAttempt = {
  readonly lesson: string;
  readonly run: string;
  readonly moves: readonly string[];
  readonly retries: number;
  readonly refused: boolean;
  readonly wrongAction: string | null;
  readonly hint: boolean;
  readonly focus: string | null;
};

function boundedList(
  value: unknown,
  limit: number,
  itemLimit: number
): boolean {
  return (
    Array.isArray(value) &&
    value.length <= limit &&
    value.every((item) => isBoundedText(item, itemLimit))
  );
}

function safeCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function optionalText(value: unknown, limit: number): boolean {
  return value === undefined || value === null || isTextUpTo(value, limit);
}

export function isLessonAttempt(v: unknown): v is LessonAttempt {
  return (
    isPlainRecord(v) &&
    isLessonKey(v['lesson']) &&
    isBoundedText(v['run'], 128) &&
    boundedList(v['moves'], 256, 8192) &&
    safeCount(v['retries']) &&
    typeof v['refused'] === 'boolean' &&
    optionalText(v['wrongAction'], 8192) &&
    typeof v['hint'] === 'boolean' &&
    (v['focus'] === null || isBoundedText(v['focus'], 64))
  );
}

const classroomNs = createAttrNamespace('classroom');
export const ClassroomBoard = classroomNs.jsonOrNull('board', (v) =>
  isLessonAttempt(v) ? { ...v, wrongAction: v.wrongAction ?? null } : null
);
