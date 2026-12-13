import { useTimers } from '@pkgs/clock-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { SpaceSessionStatusProvider } from '@pkgs/space-ui-client-ts/space-shell';
import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { ActivityIcon, WifiOffIcon } from '@pkgs/ui-root-client-ts/icons';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Status,
  Supplement,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import {
  type DeviceControlProps,
  devicePlan,
  disconnected,
  syncing,
  waiting,
} from './device-policy';

function useControlChange(device: () => DeviceControlProps) {
  const { t } = useLingui();
  const timers = useTimers();
  const [message, setMessage] = createSignal('');
  let previous: boolean | undefined;
  let disconnected = false;
  createEffect(
    () => ({
      following: device().following,
      checking: device().checking,
      offline: !device().online || device().hostOffline,
    }),
    ({ following, checking, offline }) => {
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
      } else if (disconnected) setMessage(t`Reconnected to the space.`);
      previous = following;
      disconnected = false;
      const timer = timers.setTimeout(() => setMessage(''), 5000);
      return () => timers.clearTimeout(timer);
    }
  );
  return message;
}

function useControlCopy(device: () => DeviceControlProps) {
  const { t } = useLingui();
  const role = () => (device().runsRoom === true ? t`Host` : t`Guest`);
  const host = () =>
    device().hostName?.length ? device().hostName : t`The host`;
  const title = () => {
    if (device().following) return t`Spectating`;
    if (device().hostOffline) return t`Paused`;
    if (disconnected(device())) return t`Offline`;
    return '';
  };
  const detail = () => {
    if (device().hostOffline) return t`${host()} is offline`;
    if (!device().online) {
      if (device().following) return t`Reconnect to use this device.`;
      return device().runsRoom === true
        ? t`Solo play only while offline.`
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

function useSoloExplanation(props: ControlStatusProps) {
  const timers = useTimers();
  const [expired, setExpired] = createSignal(false);
  const solo = createMemo(
    () =>
      !props.locked &&
      !props.device.online &&
      props.device.runsRoom === true &&
      !props.device.following &&
      !props.device.hostOffline &&
      !props.device.checking
  );
  createEffect(solo, (active) => {
    setExpired(false);
    if (!active) return undefined;
    const timer = timers.setTimeout(() => setExpired(true), 5000);
    return () => timers.clearTimeout(timer);
  });
  return () => !syncing(props.device) && (!solo() || !expired());
}

function DeviceNotice(props: ControlStatusProps): JSX.Element {
  const relevant = useSoloExplanation(props);
  const copy = useControlCopy(() => props.device);
  const change = useControlChange(() => props.device);
  const statusHere = () => props.plan().status === 'notice';
  const explained = (): boolean =>
    !!(copy.detail() || change() || props.device.offlineGuests);
  const shown = () => relevant() && (statusHere() || explained());
  return (
    <Show when={shown()}>
      <Section purpose="connection">
        <Show when={statusHere()}>
          <DeviceControlStatus
            device={props.device}
            plan={props.plan}
            locked={props.locked}
          />
        </Show>
        <Show when={explained()}>
          <Section purpose="status">
            <Icon
              icon={waiting(props.device) ? WifiOffIcon : ActivityIcon}
              size="sm"
              tone={waiting(props.device) ? 'warning' : 'info'}
            />
            <Section purpose="body">
              <Show when={copy.detail()}>
                <Phrase
                  purpose="annotation"
                  meaning={props.device.failed ? 'failure' : 'inactive'}
                  dataSet={
                    props.device.hostOffline
                      ? { testid: 'space-host-offline' }
                      : { testid: 'space-device-notice' }
                  }
                >
                  {copy.detail()}
                  <Show when={props.device.hostOffline}>
                    {' '}
                    · <Trans>Reconnecting automatically</Trans>
                  </Show>
                </Phrase>
              </Show>
              <Show when={!waiting(props.device) && change()}>
                <Phrase purpose="annotation" meaning="information">
                  {change()}
                </Phrase>
              </Show>
              <Show when={!waiting(props.device) && props.device.offlineGuests}>
                <Phrase purpose="annotation" meaning="warning">
                  <Trans>Disconnected: {props.device.offlineGuests}</Trans>
                </Phrase>
              </Show>
            </Section>
          </Section>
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

function DeviceControlStatus(props: ControlStatusProps): JSX.Element {
  const { t } = useLingui();
  const copy = useControlCopy(() => props.device);
  const spinnerOnly = () => props.plan().syncOnly;
  return (
    <Section
      purpose="presence"
      dataSet={{
        testid: 'space-device-control-status',
        control:
          !props.device.online && props.locked
            ? 'offline'
            : props.device.following
              ? 'following'
              : 'controlling',
      }}
    >
      <Show when={!spinnerOnly() && copy.title()}>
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
      <Show when={!spinnerOnly() && props.device.following}>
        <TakeControlButton device={props.device} plan={props.plan} />
      </Show>
      <Show when={syncing(props.device)}>
        <Loading
          scope="operation"
          label={t`Waiting for the space to sync…`}
          dataSet={{ testid: 'space-sync-indicator' }}
        />
      </Show>
    </Section>
  );
}

/**
 * Shows which device controls play and lets a spectator take control when
 * the space permits it. On a phone the bar has no room for it, so once there
 * is something to show it moves into the space's session notice. A sync in
 * progress stays in the bar as a spinner.
 */
export function SessionControl(props: {
  device: DeviceControlProps;
  access: 'watch' | 'play' | 'suspended';
  children: JSX.Element;
}) {
  const mode = useLayoutMode();
  const plan = createMemo(() =>
    devicePlan(mode(), {
      showState: props.device.following || disconnected(props.device),
      syncing: syncing(props.device),
      waiting: waiting(props.device),
    })
  );
  const locked = () => props.access !== 'play';
  const transient = createMemo(
    () =>
      syncing(props.device) ||
      (!props.device.following &&
        !props.device.hostOffline &&
        props.device.online)
  );
  return (
    <SpaceSessionStatusProvider
      following={props.device.following}
      paused={locked() && disconnected(props.device)}
      readOnly={locked()}
      liveReadOnly={props.access === 'watch'}
      transientNotice={transient()}
      toolbar={
        <Show when={plan().status === 'toolbar'}>
          <DeviceControlStatus
            device={props.device}
            plan={plan}
            locked={locked()}
          />
        </Show>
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
