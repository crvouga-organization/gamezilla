import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { CollectionContext } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { ClipboardCopy } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Transfer } from '@pkgs/ui-semantic-client-ts/semantic-field';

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
        label={<Trans>Device ID</Trans>}
        value={props.deviceId}
        copy={(text) => props.copy(text)}
        explanation={t`Stable per-device identifier; tap to copy`}
      />
    </CollectionContext>
  );
}
