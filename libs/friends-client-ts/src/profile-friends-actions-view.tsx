import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Entry } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * The profile's way to make a friend: a row under the friends count, in the
 * same panel, so it is always one tap away without outweighing who the
 * person is.
 */
export function ProfileFriendsActions(): JSX.Element {
  const router = useRouter();
  const { t } = useLingui();

  return (
    <Entry
      behavior="open"
      title={t`Find friends`}
      description={t`Search by username`}
      identity={<Subject subject="search" />}
      run={() => router.push('/search')}
    />
  );
}
