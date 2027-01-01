import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import type { ClipboardCopy } from '@platform/ui-semantic-client/semantic-field';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AccountDeviceIdField } from './account-device-id-field';
import { AccountDeviceMetaGrid } from './account-device-meta-grid';
import type { AccountDeviceView } from './account-device-view';

export type AccountDeviceDetailBodyProps = {
  readonly device: AccountDeviceView;
  /** Writes the device id to the clipboard. */
  readonly copy: ClipboardCopy;
};

/**
 * A device, in the order a person checks it: what it is, when it was used,
 * then the technical details support asks for (browser string, device id).
 */
export function AccountDeviceDetailBody(
  props: AccountDeviceDetailBodyProps
): JSX.Element {
  return (
    <>
      <AccountDeviceMetaGrid device={props.device} />
      <Show when={props.device.userAgent}>
        {(userAgent) => (
          <Collection scope="topic" title={<Trans>Technical details</Trans>}>
            <Entry
              behavior="read"
              title={<Trans>Browser</Trans>}
              description={<Phrase purpose="agent">{userAgent()}</Phrase>}
            />
          </Collection>
        )}
      </Show>
      <AccountDeviceIdField deviceId={props.device.id} copy={props.copy} />
    </>
  );
}
