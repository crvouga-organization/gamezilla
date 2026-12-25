import { Phrase } from '@platform/ui-semantic-client/semantic-content';

import type { JSX } from '@solidjs/web';

export function FriendsCountPlaceholder(): JSX.Element {
  return <Phrase purpose="label">–</Phrase>;
}
