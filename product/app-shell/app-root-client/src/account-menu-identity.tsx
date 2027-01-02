import { CollectionContext } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useGlobalMenuIdentity } from '@product/app-env-client/global-menu-identity-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** Takes a line's height while its words are still arriving. */
const BLANK_LINE = '\u00A0';

/**
 * Who this account is. The name and, once signed in, the email arrive after
 * the screen opens, so their lines are held from the start and nothing below
 * moves when they come.
 */
export function AccountMenuIdentity(props: {
  readonly holdsEmail: boolean;
}): JSX.Element {
  const identity = useGlobalMenuIdentity();
  return (
    <CollectionContext>
      <Narrative purpose="label">
        {identity().usernameLabel || BLANK_LINE}
      </Narrative>
      <Show when={props.holdsEmail || identity().email}>
        <Narrative purpose="metadata">
          {identity().email || BLANK_LINE}
        </Narrative>
      </Show>
    </CollectionContext>
  );
}
