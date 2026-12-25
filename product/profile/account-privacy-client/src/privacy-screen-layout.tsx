import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';

import type { JSX } from '@solidjs/web';

/**
 * The account privacy screen's shell: its place under Profile (the profile
 * tab at `/profile`), laid out as a settings page: each task and each part
 * of the explanation is a labelled group, as on Account and Settings.
 */
export function PrivacyScreenLayout(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Page
      purpose="settings"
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
