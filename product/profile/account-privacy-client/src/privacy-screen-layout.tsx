import { Trans } from '@platform/lingui-solid-client/macro';
import {
  type Ancestor,
  Page,
} from '@platform/ui-semantic-client/semantic-page';

import type { JSX } from '@solidjs/web';
import type { PrivacyTask } from './privacy-route';

function trail(task: PrivacyTask, fromAccount: boolean): Ancestor[] {
  const profile = { name: <Trans>Profile</Trans>, href: '/profile' };
  if (task === 'privacy')
    return [profile, { name: <Trans>Account privacy</Trans> }];
  const title = {
    export: <Trans>Export your data</Trans>,
    delete: <Trans>Delete account</Trans>,
    receipt: <Trans>Account deletion receipt</Trans>,
  };
  const parents = fromAccount
    ? [
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Account</Trans>, href: '/more/account' },
      ]
    : [{ name: <Trans>Account privacy</Trans>, href: '/profile/privacy' }];
  return [profile, ...parents, { name: title[task] }];
}

export function PrivacyScreenLayout(props: {
  readonly task: PrivacyTask;
  readonly fromAccount?: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="account-privacy"
      trail={trail(props.task, props.fromAccount === true)}
    >
      {props.children}
    </Page>
  );
}
