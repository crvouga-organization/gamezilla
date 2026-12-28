import { useLingui } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Subject } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';

export function AccountPrivacyEntry(props: {
  readonly navigate: (href: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="visit"
      title={t`Account privacy`}
      description={t`Export your data or delete your account`}
      identity={<Subject subject="archive" />}
      href="/profile/privacy"
      navigate={props.navigate}
      dataSet={{ testid: 'profile-privacy' }}
    />
  );
}
