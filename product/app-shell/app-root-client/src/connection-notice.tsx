import { createOriginAvailabilitySnapshot } from '@platform/http-context-client/solid';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { ConnectionHealth } from '@product/ui-shell-client/tasks';
import type { JSX } from '@solidjs/web';
import { causeBeforeAsking } from './connection-cause';
import {
  createConnectionCause,
  useConnectionNoticeLabel,
} from './connection-copy';

/**
 * Report the current device and service availability in the global navigation.
 * A first visitor who has not acted yet has asked the service nothing, so
 * there is no missing connection to report.
 */
export function ConnectionNotice(): JSX.Element {
  const cause = createConnectionCause();
  const origin = createOriginAvailabilitySnapshot();
  const describe = useConnectionNoticeLabel();
  return (
    <ConnectionHealth
      cause={
        origin().notAskedYet === true ? causeBeforeAsking(cause()) : cause()
      }
      describe={describe}
      testId={Handles.statusConnectionMissing}
    />
  );
}
