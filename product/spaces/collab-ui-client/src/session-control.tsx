import { useTimers } from '@platform/clock-client/solid';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Icon } from '@platform/ui-client/icon';
import { ActivityIcon, WifiOffIcon } from '@platform/ui-client/icons';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import {
  SpaceSessionStatusProvider,
  SpaceSyncMark,
  SpectatorBanner,
} from '@product/space-ui-client/space-shell';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import {
  type DeviceControlProps,
  devicePlan,
  disconnected,
  syncing,
  waiting,
} from './device-policy';

type ControlChange = 'here' | 'away' | 'reconnected';

function useControlChange(device: () => DeviceControlProps) {
  const { t } = useLingui();
  const timers = useTimers();
  const [change, setChange] = createSignal<ControlChange | null>(null);
  let previous: boolean | undefined;
  let disconnected = false;
  createEffect(
    () => ({
      following: device().following,
      runsRoom: device().runsRoom,
      checking: device().checking,
      offline: !device().online || device().hostOffline,
    }),
    ({ following, checking, offline, runsRoom }) => {
      setChange(null);
      if (checking) return;
      if (offline) {
        disconnected = true;
        return;
      }
      if (previous !== undefined && previous !== following) {
        setChange(following ? 'away' : 'here');
      } else if (disconnected && !runsRoom) setChange('reconnected');
      previous = following;
      disconnected = false;
      const timer = timers.setTimeout(() => setChange(null), 5000);
      return () => timers.clearTimeout(timer);
    }
  );
  return createMemo(() => {
    switch (change()) {
      case 'away':
        return t`Control moved to another device.`;
      case 'here':
        return t`Control moved here.`;
      case 'reconnected':
        return t`Reconnected to the space.`;
      case null:
        return '';
    }
  });
}

function useControlCopy(device: () => DeviceControlProps) {
  const { t } = useLingui();
  const role = () => (device().runsRoom === true ? t`Host` : t`Guest`);
  const host = () =>
    device().hostName?.length ? device().hostName : t`The host`;
  const title = () => {
    if (device().hostOffline) return t`Paused`;
    if (disconnected(device()) && !localHost(device())) return t`Offline`;
    return '';
  };
  const detail = () => {
    if (device().hostOffline) return t`${host()} is offline`;
    if (!device().online) {
      if (device().following) return t`Reconnect to use this device.`;
      return device().runsRoom === true
        ? ''
        : t`Play paused until you reconnect.`;
    }
    if (device().following && device().failed)
      return t`Couldn’t switch devices. Try again.`;
    if (device().controllerAbsent) return t`Your other device is disconnected.`;
    if (device().hostWaiting) return t`Waiting for the host to resume control.`;
    return '';
  };
  return { title, role, detail };
}

type ControlStatusProps = {
  readonly locked: boolean;
  readonly device: DeviceControlProps;
  readonly plan: () => ReturnType<typeof devicePlan>;
};

function localHost(device: DeviceControlProps) {
  return (
    device.runsRoom === true &&
    !device.online &&
    !device.following &&
    !device.hostOffline &&
    !device.checking
  );
}

function DeviceNoticeDetail(props: {
  readonly device: DeviceControlProps;
  readonly detail: () => string;
  readonly change: () => string;
}): JSX.Element {
  return (
    <Section purpose="status">
      <Icon
        icon={waiting(props.device) ? WifiOffIcon : ActivityIcon}
        size="sm"
        tone={waiting(props.device) ? 'warning' : 'info'}
      />
      <Section purpose="body">
        <Show when={props.detail()}>
          <Phrase
            purpose="annotation"
            meaning="inactive"
            dataSet={
              props.device.hostOffline
                ? { testid: 'space-host-offline' }
                : { testid: 'space-device-notice' }
            }
          >
            {props.detail()}
            <Show when={props.device.hostOffline}>
              {' '}
              · <Trans>Reconnecting automatically</Trans>
            </Show>
          </Phrase>
        </Show>
        <Show when={!waiting(props.device) && props.change()}>
          <Phrase purpose="annotation" meaning="information">
            {props.change()}
          </Phrase>
        </Show>
        <Show when={!waiting(props.device) && props.device.offlineGuests}>
          <Phrase purpose="annotation" meaning="warning">
            <Trans>Disconnected: {props.device.offlineGuests}</Trans>
          </Phrase>
        </Show>
      </Section>
    </Section>
  );
}

function DeviceNotice(props: ControlStatusProps): JSX.Element {
  const relevant = () =>
    !syncing(props.device) && (props.locked || !localHost(props.device));
  const copy = useControlCopy(() => props.device);
  const change = useControlChange(() => props.device);
  const statusHere = () =>
    props.plan().status === 'notice' && !props.device.following;
  const detail = () => (props.device.following ? '' : copy.detail());
  const explained = (): boolean =>
    !!(detail() || change() || props.device.offlineGuests);
  const noticeBucket = (): 'waiting' | 'session' | 'update' | undefined =>
    relevant() && (statusHere() || explained())
      ? waiting(props.device)
        ? 'waiting'
        : props.device.following
          ? 'session'
          : 'update'
      : undefined;
  return (
    <Show when={noticeBucket()} keyed>
      <Section purpose="connection">
        <Show when={statusHere()}>
          <DeviceControlStatus
            device={props.device}
            plan={props.plan}
            locked={props.locked}
          />
        </Show>
        <Show when={explained()}>
          <DeviceNoticeDetail
            device={props.device}
            detail={detail}
            change={change}
          />
        </Show>
      </Section>
    </Show>
  );
}

function DeviceControlStatus(props: ControlStatusProps): JSX.Element {
  const copy = useControlCopy(() => props.device);
  const title = () => (props.plan().syncOnly ? '' : copy.title());
  return (
    <Section
      purpose="presence"
      dataSet={{
        testid: 'space-device-control-status',
        control:
          !props.device.online && props.locked ? 'offline' : 'controlling',
      }}
    >
      <Show when={title()}>
        <Section purpose="badge">
          <Status label={title()} meaning="warning" signal="offline" />
        </Section>
        <Supplement purpose="description">{copy.role()}</Supplement>
      </Show>
      <Show when={syncing(props.device)}>
        <SpaceSyncMark />
      </Show>
    </Section>
  );
}

function DeviceToolbar(props: ControlStatusProps) {
  const copy = useControlCopy(() => props.device);
  return (
    <Show
      when={props.device.following}
      fallback={
        <Show when={props.plan().status === 'toolbar'}>
          <DeviceControlStatus {...props} />
        </Show>
      }
    >
      <SpectatorBanner
        online={props.device.online}
        waiting={waiting(props.device)}
        syncing={syncing(props.device)}
        pending={props.device.pending === true}
        notice={syncing(props.device) ? '' : copy.detail()}
        onTakeControl={props.device.onTakeControl}
      />
    </Show>
  );
}

/**
 * Shows which device controls play and lets a spectator take control when
 * the space permits it. A mirror keeps one banner at every width: it says
 * why play or a takeover waits in the same place, so nothing below it moves.
 */
export function SessionControl(props: {
  device: DeviceControlProps;
  access: 'watch' | 'play' | 'suspended';
  children: JSX.Element;
}) {
  const mode = useLayoutMode();
  const plan = createMemo(() =>
    devicePlan(mode(), {
      showState: disconnected(props.device) && !localHost(props.device),
      syncing: syncing(props.device),
    })
  );
  const locked = () => props.access !== 'play';
  const catchingUp = () =>
    props.access === 'play' &&
    props.device.runsRoom === true &&
    props.device.checking === true &&
    !props.device.hostOffline &&
    !props.device.following;
  const transient = createMemo(
    () =>
      syncing(props.device) ||
      props.device.following ||
      (!props.device.hostOffline && props.device.online)
  );
  return (
    <SpaceSessionStatusProvider
      following={props.device.following}
      paused={locked() && waiting(props.device)}
      readOnly={locked()}
      checking={catchingUp()}
      liveReadOnly={props.access === 'watch'}
      transientNotice={transient()}
      toolbar={
        <DeviceToolbar device={props.device} plan={plan} locked={locked()} />
      }
      content={
        <DeviceNotice device={props.device} plan={plan} locked={locked()} />
      }
    >
      {props.children}
    </SpaceSessionStatusProvider>
  );
}

export type { DeviceControlProps };
