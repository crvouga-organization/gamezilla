import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { SpaceSessionStatusProvider } from '@pkgs/space-ui-client-ts/space-shell';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import {
  ActivityIcon,
  ArrowLeftRightIcon,
  EyeIcon,
  WifiOffIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { Spinner } from '@pkgs/ui-root-client-ts/spinner';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Text } from '@pkgs/ui-root-client-ts/text';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { useSpaceDeviceControl } from './use-space-device-control';

type DeviceControlProps = {
  readonly runsRoom?: boolean;
  readonly hostName?: string;
  readonly hostOffline?: boolean;
  readonly hostWaiting?: boolean;
  readonly checking?: boolean;
  readonly following: boolean;
  readonly online: boolean;
  readonly controllerAbsent?: boolean;
  readonly offlineGuests?: string;
  readonly pending?: boolean;
  readonly failed?: boolean;
  readonly onTakeControl: () => void;
};

function liveReadOnly(props: DeviceControlProps): boolean {
  return props.following || (props.runsRoom !== true && !props.online);
}

function spaceReadOnly(props: DeviceControlProps): boolean {
  return liveReadOnly(props) || !!props.checking || !!props.hostOffline;
}

function useControlChange(props: DeviceControlProps) {
  const { t } = useLingui();
  const timers = useTimers();
  const [message, setMessage] = createSignal('');
  let previous: boolean | undefined;
  let disconnected = false;
  createEffect(
    () => ({
      following: props.following,
      runsRoom: props.runsRoom,
      checking: props.checking,
      offline: !props.online || props.hostOffline,
    }),
    ({ following, checking, offline, runsRoom }) => {
      setMessage('');
      if (checking) return;
      if (offline) {
        disconnected = true;
        return;
      }
      if (previous !== undefined && previous !== following) {
        setMessage(
          following
            ? t`Control moved to another device.`
            : t`Control moved here.`
        );
      } else if (disconnected && !runsRoom)
        setMessage(t`Reconnected to the space.`);
      previous = following;
      disconnected = false;
      const timer = timers.setTimeout(() => setMessage(''), 5000);
      return () => timers.clearTimeout(timer);
    }
  );
  return message;
}

function waiting(props: DeviceControlProps) {
  return props.hostOffline || props.checking || !props.online;
}

function syncing(props: DeviceControlProps) {
  return !!props.checking && !props.hostOffline;
}

function disconnected(props: DeviceControlProps) {
  return props.hostOffline || (!props.checking && !props.online);
}

function useControlCopy(props: DeviceControlProps) {
  const { t } = useLingui();
  const role = () => (props.runsRoom === true ? t`Host` : t`Guest`);
  const host = () => props.hostName || t`The host`;
  const title = () => {
    if (props.following) return t`Spectating`;
    if (props.hostOffline) return t`Paused`;
    if (disconnected(props) && !localHost(props)) return t`Offline`;
    return '';
  };
  const detail = () => {
    if (props.hostOffline) return t`${host()} is offline`;
    if (!props.online) {
      if (props.following) return t`Reconnect to use this device.`;
      return props.runsRoom === true ? '' : t`Play paused until you reconnect.`;
    }
    if (props.following && props.failed)
      return t`Couldn’t switch devices. Try again.`;
    if (props.controllerAbsent) return t`Your other device is disconnected.`;
    if (props.hostWaiting) return t`Waiting for the host to resume control.`;
    return '';
  };
  return { title, role, detail };
}

function localHost(props: DeviceControlProps): boolean {
  return props.runsRoom === true && !props.online && !spaceReadOnly(props);
}

function DeviceDetail(
  props: DeviceControlProps & { readonly detail: string }
): JSX.Element {
  return (
    <Show when={props.detail}>
      <Text
        variant="caption"
        tone={props.failed ? 'destructive' : 'secondary'}
        dataSet={
          props.hostOffline
            ? { testid: Handles.spaceHostOffline }
            : { testid: 'space-device-notice' }
        }
      >
        {props.detail}
        <Show when={props.hostOffline}>
          {' '}
          · <Trans>Reconnecting automatically</Trans>
        </Show>
      </Text>
    </Show>
  );
}

function DeviceNotice(props: DeviceControlProps): JSX.Element {
  const copy = useControlCopy(props);
  const change = useControlChange(props);
  const mode = useLayoutMode();
  const statusHere = (): boolean => mode() !== 'wide' && !!copy.title();
  const explained = (): boolean =>
    !!(copy.detail() || change() || props.offlineGuests);
  return (
    <Show
      when={
        !localHost(props) && !syncing(props) && (statusHere() || explained())
      }
    >
      <StackVertical gap="sm" paddingX="md" paddingY="sm" justify="center">
        <Show when={statusHere()}>
          <DeviceControlStatus {...props} />
        </Show>
        <Show when={explained()}>
          <StackHorizontal
            role="status"
            aria-live="polite"
            align="center"
            gap="sm"
          >
            <Icon
              icon={waiting(props) ? WifiOffIcon : ActivityIcon}
              size="sm"
              tone={waiting(props) ? 'warning' : 'info'}
            />
            <StackVertical grow shrink>
              <DeviceDetail {...props} detail={copy.detail()} />
              <Show when={!waiting(props) && change()}>
                <Text variant="caption" tone="info">
                  {change()}
                </Text>
              </Show>
              <Show when={!waiting(props) && props.offlineGuests}>
                <Text variant="caption" tone="warning">
                  <Trans>Disconnected: {props.offlineGuests}</Trans>
                </Text>
              </Show>
            </StackVertical>
          </StackHorizontal>
        </Show>
      </StackVertical>
    </Show>
  );
}

function TakeControlButton(props: DeviceControlProps): JSX.Element {
  const mode = useLayoutMode();
  const { t } = useLingui();
  return (
    <Show
      when={mode() === 'compact' && waiting(props)}
      fallback={
        <Button
          title={props.pending ? t`Switching…` : t`Take over`}
          aria-label={
            props.pending ? t`Switching…` : t`Take over on this device`
          }
          size="sm"
          disabled={!!waiting(props) || props.pending}
          onClick={props.onTakeControl}
          dataSet={{ testid: 'space-use-this-device' }}
        />
      }
    >
      <IconButton
        label={props.pending ? t`Switching…` : t`Take over on this device`}
        size="lg"
        disabled
        onClick={props.onTakeControl}
        dataSet={{ testid: 'space-use-this-device' }}
      >
        <ArrowLeftRightIcon size="lg" />
      </IconButton>
    </Show>
  );
}

function DeviceControlStatus(props: DeviceControlProps): JSX.Element {
  const { t } = useLingui();
  const copy = useControlCopy(props);
  const mode = useLayoutMode();
  const spinnerOnly = () => mode() !== 'wide' && syncing(props);
  return (
    <StackHorizontal
      role="status"
      aria-live="polite"
      align="center"
      gap="xs"
      dataSet={{
        testid: 'space-device-control-status',
        control:
          !props.online && spaceReadOnly(props)
            ? 'offline'
            : props.following
              ? 'following'
              : 'controlling',
      }}
    >
      <Show when={!spinnerOnly() && copy.title()}>
        <StackVertical>
          <Badge
            label={copy.title()}
            intent={disconnected(props) ? 'warning' : 'info'}
            icon={disconnected(props) ? WifiOffIcon : EyeIcon}
          />
        </StackVertical>
        <VisuallyHidden>
          {copy.role()}{' '}
          <Show when={props.following}>
            <Show
              when={props.online || props.checking}
              fallback={<Trans>Reconnect to use this device.</Trans>}
            >
              <Trans>Another device is in control.</Trans>
            </Show>
          </Show>
        </VisuallyHidden>
      </Show>
      <Show when={!spinnerOnly() && props.following}>
        <TakeControlButton {...props} />
      </Show>
      <Show when={syncing(props)}>
        <Spinner
          size="sm"
          dialOnly
          label={t`Waiting for the space to sync…`}
          dataSet={{ testid: 'space-sync-indicator' }}
        />
      </Show>
    </StackHorizontal>
  );
}

/**
 * Shows which device controls play and lets a spectator take control when
 * the space permits it. On a phone the bar has no room for it, so once there
 * is something to show it moves into the space's session notice. A sync in
 * progress stays in the bar as a dial, never as words.
 */
export function SpaceDeviceControlBar(props: DeviceControlProps): JSX.Element {
  const copy = useControlCopy(props);
  const mode = useLayoutMode();
  return (
    <Show when={mode() === 'wide' || !copy.title() || syncing(props)}>
      <DeviceControlStatus {...props} />
    </Show>
  );
}

export function SpaceControlSession(
  props: DeviceControlProps & { readonly children: JSX.Element }
): JSX.Element {
  const readOnly = createMemo(() => spaceReadOnly(props));
  const transient = createMemo(
    () =>
      !props.following && !props.hostOffline && (props.checking || props.online)
  );
  return (
    <SpaceSessionStatusProvider
      following={props.following}
      paused={readOnly() && !!waiting(props)}
      readOnly={readOnly()}
      liveReadOnly={liveReadOnly(props)}
      transientNotice={transient()}
      toolbar={<SpaceDeviceControlBar {...props} />}
      content={<DeviceNotice {...props} />}
    >
      {props.children}
    </SpaceSessionStatusProvider>
  );
}

export function SpaceDeviceControlProvider(props: {
  readonly runsRoom: boolean;
  readonly hostName: string;
  readonly hostOffline: boolean;
  readonly checking: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const control = useSpaceDeviceControl();
  return (
    <SpaceControlSession
      runsRoom={props.runsRoom}
      hostName={props.hostName}
      hostOffline={props.hostOffline}
      checking={
        !props.hostOffline &&
        control.network() &&
        (props.checking || !control.online())
      }
      following={control.following()}
      online={control.online()}
      controllerAbsent={control.controllerAbsent()}
      hostWaiting={control.hostWaiting()}
      offlineGuests={control.offlineGuests()}
      pending={control.pending()}
      failed={control.failed()}
      onTakeControl={control.takeControl}
    >
      {props.children}
    </SpaceControlSession>
  );
}
