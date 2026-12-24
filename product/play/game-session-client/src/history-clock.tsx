import { t } from '@lingui/core/macro';
import type { GameHistoryRecord } from './use-game-records';

type TimedRecord = Pick<GameHistoryRecord, 'timeControl' | 'result' | 'moves'>;

export function finalBalance(
  record: TimedRecord,
  remainingMs: number | null | undefined
) {
  if (
    !record.moves.length ||
    record.result === 'aborted' ||
    remainingMs == null ||
    !Number.isFinite(remainingMs) ||
    remainingMs < 0
  )
    return undefined;
  const control = record.timeControl;
  if (
    !control ||
    control.daysPerMove !== 0 ||
    !Number.isFinite(control.minutes) ||
    control.minutes <= 0
  )
    return undefined;
  return remainingMs;
}

export function clockShare(
  record: TimedRecord,
  remainingMs: number | null | undefined
) {
  const ms = finalBalance(record, remainingMs);
  const minutes = record.timeControl?.minutes;
  if (ms === undefined || minutes === undefined || !Number.isFinite(minutes))
    return undefined;
  const totalMs = minutes * 60_000;
  if (totalMs <= 0) return undefined;
  return ms / totalMs;
}

export function clockBand(share: number | undefined) {
  if (share === undefined || share < 0 || !Number.isFinite(share))
    return undefined;
  if (share === 0) return t`No time left`;
  if (share < 0.1) return t`Under 10% left`;
  if (share < 0.5) return t`10% to under 50% left`;
  return t`50% or more left`;
}
