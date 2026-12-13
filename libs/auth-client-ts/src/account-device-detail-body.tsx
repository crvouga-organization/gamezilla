import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { ClipboardCopy } from '@pkgs/ui-semantic-client-ts/semantic-field';

import type { JSX } from '@solidjs/web';
import { AccountDeviceActiveSessionLine } from './account-device-active-session-line';
import { AccountDeviceIdField } from './account-device-id-field';
import { AccountDeviceMetaGrid } from './account-device-meta-grid';
import { AccountDeviceUserAgentBlock } from './account-device-user-agent-block';
import type { AccountDeviceView } from './account-device-view';

export type AccountDeviceDetailBodyProps = {
  readonly device: AccountDeviceView;
  /** Writes the device id to the clipboard. */
  readonly copy: ClipboardCopy;
};

/** Pure layout for a device detail body — meta rows, sessions, id, UA. */
export function AccountDeviceDetailBody(
  props: AccountDeviceDetailBodyProps
): JSX.Element {
  return (
    <>
      <AccountDeviceMetaGrid device={props.device} />
      <Collection
        scope="topic"
        title={<Trans>Sessions</Trans>}
        note={
          <AccountDeviceUserAgentBlock userAgent={props.device.userAgent} />
        }
      >
        <AccountDeviceActiveSessionLine device={props.device} />
      </Collection>
      <AccountDeviceIdField deviceId={props.device.id} copy={props.copy} />
    </>
  );
}
