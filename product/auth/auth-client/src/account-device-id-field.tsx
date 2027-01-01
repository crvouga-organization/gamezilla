import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { CollectionContext } from '@platform/ui-semantic-client/semantic-collection';
import type { ClipboardCopy } from '@platform/ui-semantic-client/semantic-field';
import { Transfer } from '@platform/ui-semantic-client/semantic-field';

import type { JSX } from '@solidjs/web';

export type AccountDeviceIdFieldProps = {
  readonly deviceId: string;
  /** Writes the id to the clipboard. */
  readonly copy: ClipboardCopy;
};

/** Copy-to-clipboard field for the device id. */
export function AccountDeviceIdField(
  props: AccountDeviceIdFieldProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <CollectionContext>
      <Transfer
        purpose="identifier"
        dataSet={{ testid: 'account-device-id' }}
        label={<Trans>Device ID</Trans>}
        value={props.deviceId}
        copy={(text) => props.copy(text)}
        explanation={t`Support may ask for this. Tap to copy.`}
      />
    </CollectionContext>
  );
}
