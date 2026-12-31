import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import type { JSX } from '@solidjs/web';

/**
 * The "Friend requests" row while it has nobody to show: "None" once the
 * requests are read, a dash until then, so it never denies a request that
 * is about to appear.
 */
export function NoFriendRequests(props: {
  /** The requests, or the code that lists them, are still on the way. */
  readonly loading?: boolean | undefined;
}): JSX.Element {
  return (
    <Collection scope="sequence">
      <Entry
        behavior="read"
        title={<Trans>Friend requests</Trans>}
        value={props.loading === true ? '–' : <Trans>None</Trans>}
      />
    </Collection>
  );
}
