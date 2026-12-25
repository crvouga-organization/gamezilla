import { Trans } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { createSignal, onSettled, Show } from 'solid-js';
import { useSignOutIntent } from './sign-out-intent';

/**
 * The last sentence of a sign-out question: says when changes made here would
 * not be kept, and shows nothing when everything has been shared.
 */
export function UnsharedChangesNote(): JSX.Element {
  const intent = useSignOutIntent();
  const [unshared, setUnshared] = createSignal(0);
  onSettled(() => {
    void intent.countUnshared().then(setUnshared);
  });
  return (
    <Show when={unshared() > 0}>
      {' '}
      <Trans>
        Changes made here that have not been shared yet will not be kept.
      </Trans>
    </Show>
  );
}
