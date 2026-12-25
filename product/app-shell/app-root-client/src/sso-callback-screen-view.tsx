import { Trans } from '@platform/lingui-solid-client/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';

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
