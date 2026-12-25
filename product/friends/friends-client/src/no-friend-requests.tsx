import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import type { JSX } from '@solidjs/web';

export function NoFriendRequests(): JSX.Element {
  return (
    <Collection scope="sequence">
      <Entry
        behavior="read"
        title={<Trans>Friend requests</Trans>}
        value={<Trans>None</Trans>}
      />
    </Collection>
  );
}
