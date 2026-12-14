import { Handles } from '@libs/test-ids-shared-ts/handles';
import { ConnectionHealth } from '@pkgs/ui-shell-client-ts/opening';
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
