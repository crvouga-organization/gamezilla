import { Handles } from '@libs/test-ids-shared-ts/handles';
import { SmartphoneIcon } from '@pkgs/ui-root-client-ts/icons';
import { StatusIconSlot } from '@pkgs/ui-root-client-ts/status-icon-slot';
import type { JSX } from '@solidjs/web';
import type { ConnectionCause } from './connection-cause';
import {
  createConnectionCause,
  useConnectionNoticeLabel,
} from './connection-copy';
import { createSettledConnectionCause } from './connection-settle';

/** A reserved header slot keeps content still as connectivity changes. */
export function ConnectionNotice(): JSX.Element {
  const raw = createConnectionCause();
  const cause = createSettledConnectionCause(raw);
  return <ConnectionStatusIndicator cause={cause()} />;
}

export function ConnectionStatusIndicator(props: {
  readonly cause: ConnectionCause;
}): JSX.Element {
  const label = useConnectionNoticeLabel();
  return (
    <StatusIconSlot
      shown={props.cause !== 'connected'}
      icon={SmartphoneIcon}
      label={label(props.cause)}
      testId={Handles.statusConnectionMissing}
    />
  );
}
