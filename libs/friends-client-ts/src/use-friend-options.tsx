import type { FriendshipStatus } from '@libs/friends-shared-ts/friends-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Option } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { type Accessor, createMemo } from 'solid-js';

export function useFriendOptions({
  status,
  onRemove,
  onBlock,
  username,
  onShare,
}: {
  readonly status: Accessor<FriendshipStatus>;
  readonly onRemove: () => void;
  readonly onBlock: () => void;
  readonly username: Accessor<string>;
  readonly onShare: Accessor<(() => void) | undefined>;
}) {
  const { t } = useLingui();

  return createMemo((): Option[] => {
    const user = username();
    const block: Option = {
      task: 'block',
      label: t`Block`,
      run: onBlock,
      dataSet: { testid: Handles.friendBlock(user) },
    };
    if (status() === 'blocked_by_me' || status() === 'blocked_by_them') {
      return [];
    }
    const share = onShare();
    const sharing: Option[] =
      share === undefined
        ? []
        : [
            {
              task: 'share',
              label: t`Share profile`,
              run: share,
              dataSet: { testid: 'friend-profile-share-menu' },
            },
          ];
    if (status() !== 'friends') return [...sharing, block];
    return [
      ...sharing,
      {
        task: 'unfriend',
        label: t`Remove friend`,
        run: onRemove,
        dataSet: { testid: Handles.friendRemove(user) },
      },
      block,
    ];
  });
}
