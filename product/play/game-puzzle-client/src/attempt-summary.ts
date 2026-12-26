import type { ActorDefinition } from '@platform/actor-shared/actor';
import { currentAttemptState } from '@product/game-puzzle-shared/attempt-history';
import { decodeAttemptHistory } from '@product/game-puzzle-shared/attempt-types';

export const ATTEMPT_SUMMARY = 'attempt-summary';
export const SUMMARY_THRESHOLD = 4096;
export const SUMMARY_PAGE = 16;
export const SUMMARY_BYTES = 128 * 1024;

type Histories = readonly string[];
function histories(value: unknown): value is Histories {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= SUMMARY_PAGE &&
    value.every((item) => typeof item === 'string')
  );
}

export function summarizeHistory(text: string) {
  const history = decodeAttemptHistory(text);
  if (!history) return '';
  return JSON.stringify({
    entries: [{ action: null, state: currentAttemptState(history) }],
    cursor: 0,
    hintsUsed: history.hintsUsed,
  });
}

export const attemptSummary: ActorDefinition<Histories, Histories> = {
  name: ATTEMPT_SUMMARY,
  input: histories,
  output: histories,
  create: () => (rows) => rows.map(summarizeHistory),
};

export function summarizePosition(row: Readonly<Record<string, unknown>>) {
  const history = row['history'];
  if (typeof history !== 'string' || history.length < SUMMARY_THRESHOLD)
    return row;
  return { ...row, history: summarizeHistory(history) };
}
