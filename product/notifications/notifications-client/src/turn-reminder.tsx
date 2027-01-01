import { assert } from '@platform/assert-shared/singleton';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import {
  listFormat,
  numberFormat,
} from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SyncEngineStatus } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  type Notification,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import { TIME_CRITICAL_PRIORITY } from '@product/notifications-shared/notifications-sections';
import { type Accessor, createMemo } from 'solid-js';
import { storedInstantMs } from './use-notification-arrival-cue';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export type TurnClock = Pick<SyncEngineStatus, 'online' | 'serverAheadMs'>;

function isReminder(item: Notification): boolean {
  return (
    item.sourceType === TURN_NOTICE &&
    (item.payload['reminder'] === true ||
      (item.payload['reminder'] === undefined &&
        item.priority >= TIME_CRITICAL_PRIORITY &&
        item.body !== undefined))
  );
}

export function useReminderHeading() {
  const { t } = useLingui();
  return (item: Notification): Notification => {
    if (!isReminder(item)) return item;
    const opponent = item.avatar?.fallbackLabel;
    return {
      ...item,
      title: opponent
        ? t`Daily game against ${opponent}`
        : t`Daily game reminder`,
    };
  };
}

function duration(ms: number, locale: string): string {
  const unit = (value: number, name: string) =>
    numberFormat(locale, {
      style: 'unit',
      unit: name,
      unitDisplay: 'long',
    }).format(value);
  if (ms < HOUR_MS) return unit(ms / MINUTE_MS, 'minute');
  const days = ms >= DAY_MS;
  const size = days ? DAY_MS : HOUR_MS;
  assert.positive(size, 'A duration unit must be positive');
  const large = unit(Math.floor(ms / size), days ? 'day' : 'hour');
  const rest = ms % size;
  if (!rest) return large;
  const small = days
    ? unit(rest / HOUR_MS, 'hour')
    : unit(rest / MINUTE_MS, 'minute');
  return listFormat(locale, { type: 'unit' }).format([large, small]);
}

function readDeadline(deadline: number | null, now: number) {
  if (deadline === null) return { left: null, refreshAt: null };
  const delta = deadline - now;
  const step =
    delta <= -DAY_MS
      ? DAY_MS
      : delta <= -HOUR_MS || delta > DAY_MS
        ? HOUR_MS
        : MINUTE_MS;
  assert.positive(step, 'The reminder must advance to a later clock reading');
  const left = Math.ceil(delta / step) * step;
  return { left, refreshAt: deadline - left + step };
}

export function useTurnReminder(
  item: Accessor<Notification>,
  status: Accessor<TurnClock | undefined>
) {
  const { t, i18n } = useLingui();
  const localDeadline = createMemo(() => {
    const notice = item();
    if (!isReminder(notice) || notice.expiresAt === undefined) return null;
    const deadline = storedInstantMs(notice.expiresAt);
    return deadline === null ? null : deadline - (status()?.serverAheadMs ?? 0);
  });
  const reading = createDisplayTimedValue(
    (now) => readDeadline(localDeadline(), now),
    ({ refreshAt }) => refreshAt
  );
  function words(left: number | null, offline: boolean) {
    if (left === null)
      return offline
        ? t`Reconnect to check the clock.`
        : t`Open the board to check the clock.`;
    if (left === 0)
      return offline
        ? t`The last known move deadline has passed.`
        : t`The move deadline has passed.`;
    const time = duration(Math.abs(left), i18n().locale);
    if (left < 0)
      return offline
        ? t`The last known move deadline passed ${time} ago.`
        : t`The move deadline passed ${time} ago.`;
    return offline
      ? t`${time} until the last known move deadline.`
      : t`${time} left to move.`;
  }
  return createMemo(() => {
    const shown = item();
    if (!isReminder(shown)) return null;
    const { left } = reading();
    return {
      message: { ...shown, body: words(left, status()?.online === false) },
      urgent: left !== null && left > 0,
    };
  });
}
