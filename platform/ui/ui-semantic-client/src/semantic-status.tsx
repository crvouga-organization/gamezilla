import { StackHorizontal } from '@platform/ui-client/stack';
import { SwapText, Text } from '@platform/ui-client/text';
import './private-changing-value.css';
import {
  Badge,
  type BadgeIntent,
  type BadgeProps,
  CurrentBadge,
  type FixedBadgeProps,
  HostBadge,
  LiveBadge,
} from '@platform/ui-client/badge';
import {
  CheckIcon,
  ChevronsRightIcon,
  CircleCheckIcon,
  ClockIcon,
  CompassIcon,
  EyeIcon,
  FlameIcon,
  LockIcon,
  MonitorIcon,
  SearchIcon,
  ServerIcon,
  WifiOffIcon,
  XIcon,
} from '@platform/ui-client/icons';

import {
  StatusDot,
  type StatusDotStatus,
} from '@platform/ui-client/status-dot';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

import type { Tracking } from './structure-policy';

export type StatusMeaning =
  | Exclude<BadgeIntent, 'brand'>
  | 'current'
  | 'unread'
  | 'badge'
  | 'preference'
  | 'available';
const meaning = {
  current: 'brand',
  unread: 'brand',
  badge: 'brand',
  preference: 'brand',
  available: 'brand',
  neutral: 'neutral',
  info: 'info',
  warning: 'warning',
  destructive: 'destructive',
  reward: 'reward',
  success: 'success',
} as const satisfies Record<StatusMeaning, BadgeIntent>;

type StatusProps = {
  signal?: keyof typeof statusSymbols;
  meaning: StatusMeaning;
  dataSet?: Tracking | undefined;
  presence?: BadgeProps['dot'];
} & (
  | { subject: 'rating'; label: string | null }
  | {
      subject?:
        | 'count'
        | 'participant'
        | 'identity'
        | 'entitlement'
        | 'progress'
        | 'seat-event'
        | 'fact'
        | 'result'
        | undefined;
      label: JSX.Element;
    }
);

const pendingRating = ' '.repeat(4);

const treatment = {
  rating: { size: 'md', tone: 'subtle' },
  count: { size: 'sm', tone: 'solid' },
  participant: { size: 'sm', tone: 'subtle' },
  identity: { size: 'sm', tone: 'solid' },
  entitlement: { size: 'md', tone: 'solid' },
  progress: { size: 'md', tone: 'solid' },
  fact: { size: 'md', tone: 'subtle' },
  'seat-event': { size: 'md', tone: 'subtle' },
  result: { size: 'sm', tone: 'solid' },
} as const satisfies Record<
  NonNullable<StatusProps['subject']>,
  Pick<BadgeProps, 'size' | 'tone'>
>;

export function Status(props: StatusProps): JSX.Element {
  const plan = () => treatment[props.subject ?? 'fact'];
  const pending = () => props.subject === 'rating' && props.label === null;
  return (
    <Badge
      label={pending() ? pendingRating : props.label}
      intent={meaning[props.meaning]}
      size={plan().size}
      tone={plan().tone}
      icon={
        props.signal === undefined ? undefined : statusSymbols[props.signal]
      }
      invisible={pending()}
      dot={props.presence}
      dataSet={
        props.subject === 'seat-event'
          ? { ...props.dataSet, 'seat-event': 'true' }
          : props.dataSet
      }
    />
  );
}

/** A relationship between the visitor and the current session. */
export function SessionStatus(
  props: FixedBadgeProps & { state: 'host' | 'live' | 'current' }
): JSX.Element {
  return (
    <Show
      when={props.state === 'host'}
      fallback={
        <Show
          when={props.state === 'live'}
          fallback={<CurrentBadge dataSet={props.dataSet} />}
        >
          <LiveBadge dataSet={props.dataSet} />
        </Show>
      }
    >
      <HostBadge size="sm" dataSet={props.dataSet} />
    </Show>
  );
}

type SupplementProps = {
  children: JSX.Element;
} & (
  | { purpose: 'diagnostic'; testId: string; id?: never; dataSet?: never }
  | {
      purpose: 'description' | 'instruction' | 'announcement';
      id?: string;
      testId?: string;
      dataSet?: Tracking;
    }
);

/** Descriptions complete a name, announcements report a change, diagnostics never enter the accessibility tree. */
export function Supplement(props: SupplementProps): JSX.Element {
  const updates = () => props.purpose === 'announcement';
  return (
    <Show
      when={props.purpose !== 'diagnostic'}
      fallback={
        <span hidden data-testid={props.testId}>
          {props.children}
        </span>
      }
    >
      <VisuallyHidden
        id={props.id}
        testId={props.testId}
        dataSet={props.dataSet}
        role={updates() ? 'status' : undefined}
        aria-live={updates() ? 'polite' : undefined}
        aria-atomic={updates() ? true : undefined}
      >
        {props.children}
      </VisuallyHidden>
    </Show>
  );
}

const statusSymbols = {
  streak: FlameIcon,
  restricted: LockIcon,
  exploring: CompassIcon,
  offline: WifiOffIcon,
  spectating: EyeIcon,
} as const;

export type Availability = Exclude<StatusDotStatus, 'unread'>;
type Indicator =
  | { subject: 'message'; unread: boolean; name: string; dataSet?: Tracking }
  | { subject: 'connection' | 'person'; state: Availability; name?: string }
  | { subject: 'service'; state: Availability; name: string };

/** A change in read state must not move the message's actions or announce a read message as unread. */
export function Indicator(props: Indicator): JSX.Element {
  return (
    <StatusDot
      size={props.subject === 'connection' ? 'lg' : 'sm'}
      status={
        props.subject === 'message'
          ? props.unread
            ? 'unread'
            : undefined
          : props.state
      }
      color={
        props.subject === 'message' && !props.unread ? 'transparent' : undefined
      }
      label={
        props.subject === 'message' && !props.unread ? undefined : props.name
      }
      dataSet={
        props.subject === 'message' && props.unread ? props.dataSet : undefined
      }
    />
  );
}

export function CurrentValue(props: {
  readonly value: string;
  readonly trailing?: JSX.Element;
  /** In an Entry's control slot, reserve a column for a live status or a longer detail. */
  readonly purpose?: 'status' | 'detail';
}): JSX.Element {
  return (
    <StackHorizontal
      align="center"
      gap="sm"
      dataSet={{ 'current-value': props.purpose ?? '' }}
    >
      <Text
        variant={props.purpose ? 'body' : 'inherit'}
        tone="secondary"
        align={props.purpose ? 'end' : 'start'}
        lines={props.purpose === 'detail' ? 2 : 1}
        dataSet={{ 'current-value-label': '' }}
      >
        {props.purpose ? <SwapText>{props.value}</SwapText> : props.value}
      </Text>
      {props.trailing}
    </StackHorizontal>
  );
}

/** Alternate explanations share a footprint. Only the current explanation is exposed. */
export function ValueExplanation<T>(props: {
  readonly possibilities: readonly T[];
  readonly current: T;
  readonly describe: (value: T) => JSX.Element;
}): JSX.Element {
  return (
    <Text variant="inherit" dataSet={{ 'value-explanations': '' }}>
      <For each={props.possibilities}>
        {(value) => (
          <span
            aria-hidden={props.current === value ? 'false' : 'true'}
            style={{
              visibility: props.current === value ? 'visible' : 'hidden',
            }}
          >
            {props.describe(value)}
          </span>
        )}
      </For>
    </Text>
  );
}

import { Trans } from '@platform/lingui-solid-client/macro';
import { useSlowLoading } from '@platform/ui-client/use-slow-loading';
import { Alert, Alerts, Loading } from './semantic-state';

function OnItsWay(): JSX.Element {
  const canBeFelt = useSlowLoading(() => 'loading');
  return (
    <Show when={canBeFelt()}>
      <Alerts scope="page" lifetime="event">
        <Alert severity="info">
          <Trans>Opening…</Trans>
        </Alert>
      </Alerts>
    </Show>
  );
}

const signals = {
  opening: () => <OnItsWay />,
  elapsed: () => <ClockIcon size="sm" tone="secondary" />,
  accepted: () => <CheckIcon size="sm" tone="success" />,
  disconnected: () => <WifiOffIcon size="lg" tone="warning" />,
  server: () => <ServerIcon size="sm" />,
  client: () => <MonitorIcon size="sm" />,
};
const solve = {
  started: () => null,
  loading: () => <Loading scope="operation" />,
  empty: () => <SearchIcon size="md" tone="secondary" />,
  limited: () => <SearchIcon size="md" tone="secondary" />,
  offline: () => <WifiOffIcon size="md" tone="secondary" />,
  waiting: () => <ClockIcon size="md" tone="secondary" />,
  solved: () => <CircleCheckIcon size="md" tone="success" bold />,
  failed: () => <XIcon size="md" tone="destructive" bold />,
  skipped: () => <ChevronsRightIcon size="md" tone="secondary" />,
};

type SignalMeaning =
  | { event: keyof typeof signals; attempt?: never }
  | { event: 'attempt'; attempt: keyof typeof solve };
/**
 * A sign beside an event. `opening` answers a tap whose dialog is still being
 * downloaded, once the wait can be felt.
 */
export function Signal(props: SignalMeaning): JSX.Element {
  return (
    <>
      {props.event === 'attempt'
        ? solve[props.attempt]()
        : signals[props.event]()}
    </>
  );
}

import { Switch } from '@platform/ui-client/switch';
import type { Named, Value } from './interaction-policy';

export function Setting(props: Named & Value<boolean>): JSX.Element {
  return (
    <Switch
      value={props.value}
      onValueChange={props.change}
      label={props.label}
      aria-label={props.accessibleName}
      disabled={props.disabled}
      dataSet={props.dataSet}
    />
  );
}

import { type UiCue, useUiCue } from '@platform/ui-client/theme-context';

const feedback = {
  'placement-accepted': 'drop-accepted',
  'placement-refused': 'drop-rejected',
  'selection-cancelled': 'cancel',
  'member-arrived': 'space-person-joined',
  'member-departed': 'space-person-left',
  'session-ended': 'space-left',
  'message-arrived': 'notification',
  available: 'friend-online',
  unavailable: 'friend-offline',
} as const satisfies Record<string, UiCue>;

export function useFeedback() {
  const emit = useUiCue();
  return (event: keyof typeof feedback) => emit(feedback[event]);
}

export { useRelativeTimeLabel as useEventTime } from '@platform/ui-client/relative-time';
