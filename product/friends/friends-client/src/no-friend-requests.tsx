import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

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
