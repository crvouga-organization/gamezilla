import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * `/sso-callback`, presentational: the one state a person sees while a hosted
 * sign-in redirect completes — a centered "Signing in…" indicator. The route
 * finishes the redirect and leaves for where sign-in started.
 */
export function SsoCallbackScreenView(): JSX.Element {
  return (
    <Section purpose="recovery">
      <Loading scope="page" caption={<Trans>Signing in…</Trans>} />
    </Section>
  );
}
