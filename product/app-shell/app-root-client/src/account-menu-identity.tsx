import { CollectionContext } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useGlobalMenuIdentity } from '@product/app-env-client/global-menu-identity-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function AccountMenuIdentity(): JSX.Element {
  const identity = useGlobalMenuIdentity();
  return (
    <Show when={identity().usernameLabel || identity().email}>
      <CollectionContext>
        <Show when={identity().usernameLabel}>
          {(name) => <Narrative purpose="label">{name()}</Narrative>}
        </Show>
        <Show when={identity().email}>
          {(address) => <Narrative purpose="metadata">{address()}</Narrative>}
        </Show>
      </CollectionContext>
    </Show>
  );
}
