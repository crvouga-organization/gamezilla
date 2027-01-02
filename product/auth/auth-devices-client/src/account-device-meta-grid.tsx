import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AccountDeviceMetaPair } from './account-device-meta-pair';
import {
  formatModelLine,
  formatOsLine,
  formatPlatform,
  formatTimestamp,
  knownOrNull,
} from './device-parsers';

export type AccountDeviceMetaGridProps = {
  readonly device: AccountDeviceView;
};

function appVersion(device: AccountDeviceView): string | null {
  const parts = [
    device.appVersion,
    device.appBuildNumber === null ? null : `(${device.appBuildNumber})`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(' ');
}

function KnownPair(props: {
  readonly label: JSX.Element;
  readonly value: string | null;
}): JSX.Element {
  return (
    <Show when={props.value}>
      {(value) => (
        <AccountDeviceMetaPair
          label={props.label}
          valueAtom={<Phrase purpose="citation">{value()}</Phrase>}
        />
      )}
    </Show>
  );
}

function useAppLine(): (device: AccountDeviceView) => string | null {
  const { t } = useLingui();
  return (device) => {
    const version = appVersion(device);
    const platform = device.platform?.toLowerCase() ?? null;
    if (platform === null) return version;
    const kind =
      platform === 'web'
        ? t`Web app`
        : t`${formatPlatform(device.platform)} app`;
    return version === null ? kind : `${kind} ${version}`;
  };
}

function DeviceFacts(props: AccountDeviceMetaGridProps): JSX.Element {
  const appLine = useAppLine();
  const model = () =>
    knownOrNull(
      formatModelLine(props.device.deviceBrand, props.device.deviceModelName)
    );
  const system = () =>
    knownOrNull(formatOsLine(props.device.osName, props.device.osVersion));
  const app = () => appLine(props.device);
  const unknown = () => model() === null && system() === null && app() === null;
  return (
    <Collection scope="topic" title={<Trans>Device</Trans>}>
      <KnownPair label={<Trans>Model</Trans>} value={model()} />
      <KnownPair label={<Trans>System</Trans>} value={system()} />
      <KnownPair label={<Trans>App</Trans>} value={app()} />
      <Show when={unknown()}>
        <Entry
          behavior="read"
          title={<Trans>This device has not shared any details</Trans>}
        />
      </Show>
    </Collection>
  );
}

function DeviceActivity(props: AccountDeviceMetaGridProps): JSX.Element {
  const { i18n } = useLingui();
  const known = (value: string | null) =>
    value === null ? null : formatTimestamp(value, i18n().locale);
  return (
    <Collection
      scope="topic"
      title={<Trans>Activity</Trans>}
      note={
        <Show when={!props.device.current}>
          <Trans>
            Not your device? Open Devices and choose Sign out of all devices.
          </Trans>
        </Show>
      }
    >
      <KnownPair
        label={<Trans>First used</Trans>}
        value={known(props.device.firstSeenAt ?? props.device.createdAt)}
      />
      <KnownPair
        label={<Trans>Last active</Trans>}
        value={known(props.device.lastSeenAt)}
      />
      <Show when={props.device.current}>
        <KnownPair
          label={<Trans>Signed in until</Trans>}
          value={known(props.device.latestSessionExpiresAt)}
        />
      </Show>
    </Collection>
  );
}

/**
 * What the device is and when it was used, known facts only: an unknown
 * value has no row instead of a dash.
 */
export function AccountDeviceMetaGrid(
  props: AccountDeviceMetaGridProps
): JSX.Element {
  return (
    <>
      <DeviceFacts device={props.device} />
      <DeviceActivity device={props.device} />
    </>
  );
}
