import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Icon } from '@platform/ui-client/icon';
import { ActivityIcon, WifiOffIcon } from '@platform/ui-client/icons';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import {
  SpaceSessionStatusProvider,
  SpectatorBanner,
} from '@product/space-ui-client/space-shell';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  type DeviceControlProps,
  devicePlan,
  disconnected,
  syncing,
  waiting,
} from './device-policy';

type ControlChange = 'here' | 'away' | 'released' | 'reconnected';

function useControlChange(device: () => DeviceControlProps) {
  const { t } = useLingui();
  const timers = useTimers();
  const [change, setChange] = createSignal<ControlChange | null>(null);
  let previous: boolean | undefined;
  let disconnected = false;
  createSteadyEffect(
    () => ({
      following: device().following,
      released: device().controlReleased === true,
      runsRoom: device().runsRoom,
      checking: device().checking,
      offline: !device().online || device().hostOffline,
    }),
    ({ following, released, checking, offline, runsRoom }) => {
      setChange(null);
      if (checking) return;
      if (offline) {
        disconnected = true;
        return;
      }
      if (previous !== undefined && previous !== following) {
        setChange(following ? (released ? 'released' : 'away') : 'here');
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
      case 'released':
        return t`Control released.`;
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
    if (device().following) {
      return device().controlReleased === true
        ? t`Control released`
        : t`Spectating`;
    }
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
  readonly reason: () => string;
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
            meaning={props.device.failed ? 'failure' : 'inactive'}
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
        <Show when={props.reason()}>
          <Phrase
            purpose="annotation"
            meaning="inactive"
            dataSet={{ testid: 'space-device-reason' }}
          >
            {props.reason()}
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
  const statusHere = () => props.plan().status === 'notice';
  const { t } = useLingui();
  const reason = (): string =>
    statusHere() &&
    props.device.following &&
    !waiting(props.device) &&
    !copy.detail() &&
    !change()
      ? props.device.controlReleased === true
        ? t`No device is in control.`
        : t`Another of your devices is in control.`
      : '';
  const detail = () =>
    props.device.following && !waiting(props.device) ? '' : copy.detail();
  const explained = (): boolean =>
    !!(detail() || change() || reason() || props.device.offlineGuests);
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
            reason={reason}
          />
        </Show>
      </Section>
    </Show>
  );
}

function TakeControlButton(props: {
  readonly device: DeviceControlProps;
  readonly plan: () => ReturnType<typeof devicePlan>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.plan().takeover === 'symbol'}
      fallback={
        <Action
          purpose="primary"
          scope="item"
          label={props.device.pending ? t`Switching…` : t`Take over`}
          name={
            props.device.pending ? t`Switching…` : t`Take over on this device`
          }
          disabled={waiting(props.device) || props.device.pending}
          run={props.device.onTakeControl}
          dataSet={{ testid: 'space-use-this-device' }}
        />
      }
    >
      <Command
        intent="take-control"
        label={
          props.device.pending ? t`Switching…` : t`Take over on this device`
        }
        disabled
        run={props.device.onTakeControl}
        dataSet={{ testid: 'space-use-this-device' }}
      />
    </Show>
  );
}

function controlAttribute(device: DeviceControlProps, locked: boolean): string {
  if (!device.online && locked) return 'offline';
  return device.following ? 'following' : 'controlling';
}

function DeviceControlStatus(props: ControlStatusProps): JSX.Element {
  const { t } = useLingui();
  const copy = useControlCopy(() => props.device);
  const spinnerOnly = () => props.plan().syncOnly;
  const titled = () => !spinnerOnly() && copy.title() !== '';
  const takeover = () => !spinnerOnly() && props.device.following;
  const parts = () =>
    [titled(), takeover(), syncing(props.device)].map(String).join();
  return (
    <Show when={parts()} keyed>
      <Section
        purpose="presence"
        dataSet={{
          testid: 'space-device-control-status',
          control: controlAttribute(props.device, props.locked),
        }}
      >
        <Show when={titled()}>
          <Section purpose="badge">
            <Status
              label={copy.title()}
              meaning={disconnected(props.device) ? 'warning' : 'info'}
              signal={disconnected(props.device) ? 'offline' : 'spectating'}
            />
          </Section>
          <Supplement purpose="description">
            {copy.role()}{' '}
            <Show when={props.device.following}>
              <Show
                when={props.device.online || props.device.checking}
                fallback={<Trans>Reconnect to use this device.</Trans>}
              >
                <Trans>Another device is in control.</Trans>
              </Show>
            </Show>
          </Supplement>
        </Show>
        <Show when={takeover()}>
          <TakeControlButton device={props.device} plan={props.plan} />
        </Show>
        <Show when={syncing(props.device)}>
          <Loading
            scope="sync"
            label={t`Waiting for the space to sync…`}
            dataSet={{ testid: 'space-sync-indicator' }}
          />
        </Show>
      </Section>
    </Show>
  );
}

function DeviceToolbar(props: ControlStatusProps) {
  const copy = useControlCopy(() => props.device);
  return (
    <Show when={props.plan().status === 'toolbar'}>
      <Show
        when={props.device.following && !waiting(props.device)}
        fallback={<DeviceControlStatus {...props} />}
      >
        <SpectatorBanner
          pending={props.device.pending === true}
          released={props.device.controlReleased === true}
          notice={copy.detail()}
          onTakeControl={props.device.onTakeControl}
        />
      </Show>
    </Show>
  );
}

/**
 * Shows which device controls play and lets a spectator take control when
 * the space permits it. Connected mirrors use the same banner at every width.
 * Sync and offline notices retain their own placement.
 */
export function SessionControl(props: {
  device: DeviceControlProps;
  access: 'watch' | 'play' | 'suspended';
  children: JSX.Element;
}) {
  const mode = useLayoutMode();
  const plan = createMemo(() =>
    devicePlan(mode(), {
      showState:
        (props.device.following && waiting(props.device)) ||
        (disconnected(props.device) && !localHost(props.device)),
      syncing: syncing(props.device),
      waiting: waiting(props.device),
    })
  );
  const locked = () => props.access !== 'play';
  const reached = createMemo<boolean>(
    (before) => before === true || !waiting(props.device)
  );
  const catchingUp = () =>
    props.access === 'play' &&
    props.device.runsRoom === true &&
    props.device.checking === true &&
    !props.device.hostOffline &&
    !props.device.following;
  const transient = createMemo(
    () =>
      syncing(props.device) ||
      (!props.device.following &&
        !props.device.hostOffline &&
        props.device.online)
  );
  const controlToggle = createMemo(() => {
    if (!props.device.online || waiting(props.device)) return undefined;
    if (props.device.following) {
      return {
        spectating: true,
        released: props.device.controlReleased === true,
        pending: props.device.pending === true,
        onToggle: props.device.onTakeControl,
      };
    }
    if (
      props.device.multiDevice === true &&
      props.device.onReleaseControl !== undefined
    ) {
      return {
        spectating: false,
        released: false,
        pending: props.device.pending === true,
        onToggle: () => props.device.onReleaseControl?.(),
      };
    }
    return undefined;
  });
  return (
    <SpaceSessionStatusProvider
      following={props.device.following}
      paused={locked() && waiting(props.device)}
      connecting={locked() && syncing(props.device) && !reached()}
      readOnly={locked()}
      checking={catchingUp()}
      liveReadOnly={props.access === 'watch'}
      transientNotice={transient()}
      controlToggle={controlToggle()}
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
