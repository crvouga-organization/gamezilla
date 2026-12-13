import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';

import type { JSX } from '@solidjs/web';

/**
 * The account privacy screen's shell: its place under Profile (the profile
 * tab at `/profile`) and one readable column for the body.
 */
export function PrivacyScreenLayout(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Page
      purpose="document"
      route="account-privacy"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Account privacy</Trans> },
      ]}
    >
      {props.children}
    </Page>
  );
}
