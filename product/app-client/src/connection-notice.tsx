import { Handles } from '@product/test-ids-shared/handles';
import { ConnectionHealth } from '@platform/ui-shell-client/tasks';
import type { JSX } from '@solidjs/web';
import {
  createConnectionCause,
  useConnectionNoticeLabel,
} from './connection-copy';

/** Report the current device and service availability in the global navigation. */
export function ConnectionNotice(): JSX.Element {
  const cause = createConnectionCause();
  const describe = useConnectionNoticeLabel();
  return (
    <ConnectionHealth
      cause={cause()}
      describe={describe}
      testId={Handles.statusConnectionMissing}
    />
  );
}
