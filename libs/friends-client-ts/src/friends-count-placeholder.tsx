import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';

export function FriendsCountPlaceholder(): JSX.Element {
  return <Phrase purpose="label">–</Phrase>;
}
