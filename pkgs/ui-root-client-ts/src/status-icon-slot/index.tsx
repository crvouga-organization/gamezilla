import { useTimers } from '@pkgs/clock-client-ts/solid';
import { componentId } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Show,
} from 'solid-js';
import type { IconComponent } from '../create-icon/index';
import { ServerIcon, WifiOffIcon } from '../icons';
import { type UiCue, useUiCue } from '../theme-context';

export type StatusIconSlotProps = {
  /** Whether the status holds; the slot stays either way. */
  shown: boolean;
  icon: IconComponent;
  /** What the status means, for assistive technology and the tooltip. */
  label: string;
  /** Rendered as `data-testid` on the shown status. */
  testId?: string | undefined;
};

/**
 * `StatusIconSlot` -- a fixed 32px slot in a bar that shows a status glyph
 * while the status holds, and keeps its room (empty) while it does not, so
 * the bar never reflows when the status comes and goes. The glyph is a
 * `status` region named by `label` (also its tooltip); color never carries
 * the status alone.
 *
 * @example
 * ```tsx
 * <StatusIconSlot shown={hostOffline()} icon={WifiOffIcon} label={t`The host is offline.`} />
 * ```
 */
export function StatusIconSlot(props: StatusIconSlotProps): JSX.Element {
  return (
    <div
      class="box h-8 w-8 shrink-0 items-center justify-center"
      data-component={componentId('StatusIconSlot')}
    >
      <Show when={props.shown}>
        <span
          class="box items-center justify-center"
          role="status"
          title={props.label}
          data-testid={props.testId}
        >
          <props.icon size="md" />
          <span class="sr-only">{props.label}</span>
        </span>
      </Show>
    </div>
  );
}

export type ConnectionCause =
  | 'connected'
  | 'checking'
  | 'workingOffline'
  | 'deviceOffline'
  | 'unreachable';

export const CONNECTION_SETTLE_MS = 3_000;

function isTransient(cause: ConnectionCause): boolean {
  return (
    cause === 'checking' || cause === 'unreachable' || cause === 'deviceOffline'
  );
}

export function createSettledConnectionCause(
  cause: Accessor<ConnectionCause>
): Accessor<ConnectionCause> {
  const timers = useTimers();
  const transient = createMemo(() => isTransient(cause()));
  const [lasted, setLasted] = createSignal(false);
  createEffect(transient, (isMissing) => {
    if (!isMissing) {
      setLasted(false);
      return;
    }
    const timer = timers.setTimeout(
      () => setLasted(true),
      CONNECTION_SETTLE_MS
    );
    return () => timers.clearTimeout(timer);
  });
  return () => {
    const current = cause();
    return isTransient(current) && !lasted() ? 'connected' : current;
  };
}

export type HeardConnection = 'unknown' | 'connected' | 'missing' | 'chosen';

export type ConnectionHearing = {
  readonly heard: HeardConnection;
  readonly cue: UiCue | undefined;
};

function isMissing(cause: ConnectionCause): boolean {
  return cause === 'deviceOffline' || cause === 'unreachable';
}

function stays(heard: HeardConnection): ConnectionHearing {
  return { heard, cue: undefined };
}

function hearReturn(heard: HeardConnection): ConnectionHearing {
  return heard === 'missing'
    ? { heard: 'connected', cue: 'connection-restored' }
    : stays('connected');
}

function hearLoss(heard: HeardConnection): ConnectionHearing {
  if (heard === 'connected') {
    return { heard: 'missing', cue: 'connection-lost' };
  }
  return stays(heard === 'chosen' ? 'missing' : heard);
}

export function hearConnection(
  heard: HeardConnection,
  raw: ConnectionCause,
  settled: ConnectionCause
): ConnectionHearing {
  if (settled === 'workingOffline') return stays('chosen');
  if (settled === 'connected') {
    return raw === 'connected' ? hearReturn(heard) : stays(heard);
  }
  return isMissing(settled) ? hearLoss(heard) : stays(heard);
}

export function useConnectionCues(
  raw: Accessor<ConnectionCause>,
  settled: Accessor<ConnectionCause>
): void {
  const cue = useUiCue();
  let heard: HeardConnection = 'unknown';
  createEffect(
    () => ({ raw: raw(), settled: settled() }),
    (now) => {
      const hearing = hearConnection(heard, now.raw, now.settled);
      heard = hearing.heard;
      if (hearing.cue !== undefined) cue(hearing.cue);
    }
  );
}

type Connection = {
  readonly cause: ConnectionCause;
  readonly describe: (cause: ConnectionCause) => string;
  readonly testId: string;
};
export function SettledConnection(props: Connection) {
  const Symbol: IconComponent = (iconProps) => (
    <Show
      when={props.cause === 'unreachable' || props.cause === 'checking'}
      fallback={<WifiOffIcon {...iconProps} />}
    >
      <ServerIcon {...iconProps} />
    </Show>
  );
  return (
    <StatusIconSlot
      shown={props.cause !== 'connected'}
      icon={Symbol}
      label={props.describe(props.cause)}
      testId={props.testId}
    />
  );
}
export function ConnectionHealth(props: Connection) {
  const raw = () => props.cause;
  const settled = createSettledConnectionCause(raw);
  useConnectionCues(raw, settled);
  return (
    <SettledConnection
      cause={settled()}
      describe={props.describe}
      testId={props.testId}
    />
  );
}
