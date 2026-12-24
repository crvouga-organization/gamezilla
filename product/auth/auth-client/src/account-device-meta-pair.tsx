import { Entry } from '@platform/ui-semantic-client/semantic-collection';

import type { JSX } from '@solidjs/web';

export type AccountDeviceMetaPairProps = {
  label: JSX.Element;
  /** Atom that renders the value for this pair (e.g. `<AccountDeviceOsText>`). */
  valueAtom: JSX.Element;
};

/** Detail row — label on the left, atom-rendered value right-aligned. */
export function AccountDeviceMetaPair(
  props: AccountDeviceMetaPairProps
): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.label}
      value={props.valueAtom}
      valueKind="device"
    />
  );
}
