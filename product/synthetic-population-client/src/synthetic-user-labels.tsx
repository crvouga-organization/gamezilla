import {
  dateTimeFormat,
  numberFormat,
} from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Status,
  useEventTime,
} from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';

const SHORT_ID_LENGTH = 8;

export function shortId(id: string): string {
  return id.slice(0, SHORT_ID_LENGTH);
}

export function useActivityLabel(): (activity: string) => string {
  const { t } = useLingui();
  const labels: Readonly<Record<string, () => string>> = {
    offline: () => t`Offline`,
    authenticating: () => t`Signing in`,
    browsing: () => t`Browsing`,
    hosting: () => t`Starting a space`,
    joining: () => t`Joining a space`,
    matchmaking: () => t`Looking for an opponent`,
    playing: () => t`Playing`,
    postGame: () => t`After a game`,
    recovering: () => t`Recovering`,
    loggingOut: () => t`Signing out`,
  };
  return (activity) => labels[activity]?.() ?? activity;
}

function useFormattedMoment(
  options: Intl.DateTimeFormatOptions
): (at: string | number) => string {
  const { i18n } = useLingui();
  return (at) => {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return String(at);
    return dateTimeFormat(i18n().locale, options).format(date);
  };
}

export function useMomentLabel(): (at: string | number) => string {
  return useFormattedMoment({ dateStyle: 'medium', timeStyle: 'short' });
}

export function useInstantLabel(): (at: string | number) => string {
  return useFormattedMoment({
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** How long ago a moment was ("20s ago"), kept current as time passes. */
export function Since(props: { readonly at: string | number }): JSX.Element {
  const since = useEventTime(() => new Date(props.at).toISOString());
  return <>{since()}</>;
}

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

export function useDurationLabel(): (milliseconds: number) => string {
  const { i18n } = useLingui();
  const unit = (value: number, name: 'hour' | 'minute' | 'second') =>
    numberFormat(i18n().locale, {
      style: 'unit',
      unit: name,
      unitDisplay: 'short',
    }).format(value);
  const pair = (large: string, rest: number, small: () => string) =>
    rest === 0 ? large : `${large} ${small()}`;
  return (milliseconds) => {
    const seconds = Math.round(milliseconds / 1000);
    const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    if (minutes === 0) return unit(seconds, 'second');
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    if (hours === 0)
      return pair(unit(minutes, 'minute'), seconds % SECONDS_PER_MINUTE, () =>
        unit(seconds % SECONDS_PER_MINUTE, 'second')
      );
    return pair(unit(hours, 'hour'), minutes % MINUTES_PER_HOUR, () =>
      unit(minutes % MINUTES_PER_HOUR, 'minute')
    );
  };
}

/**
 * Whether a Synthetic User is paused, as a tag: a paused one is named in the
 * warning hue, an available one in the success hue.
 */
export function AvailabilityBadge(props: { paused: boolean }): JSX.Element {
  const { t } = useLingui();
  return (
    <Status
      subject="participant"
      label={props.paused ? t`Paused` : t`Available`}
      meaning={props.paused ? 'warning' : 'success'}
    />
  );
}
