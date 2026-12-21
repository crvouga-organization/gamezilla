import type { FriendshipStatus } from '@libs/friends-shared-ts/friends-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Option } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { type Accessor, createMemo } from 'solid-js';

type FriendOptions = {
  readonly status: Accessor<FriendshipStatus>;
  readonly onRemove: () => void;
  readonly onBlock: () => void;
  readonly onReport: () => void;
  readonly username: Accessor<string>;
  readonly onShare: Accessor<(() => void) | undefined>;
};

export function useFriendOptions({
  status,
  onRemove,
  onBlock,
  onReport,
  username,
  onShare,
}: FriendOptions) {
  const { t } = useLingui();

  return createMemo((): Option[] => {
    const user = username();
    if (status() === 'blocked_by_me' || status() === 'blocked_by_them') {
      return [];
    }
    const block: Option = {
      task: 'block',
      label: t`Block`,
      run: () => onBlock(),
      dataSet: { testid: Handles.friendBlock(user) },
    };
    const report: Option = {
      task: 'report',
      label: t`Report and block`,
      run: () => onReport(),
      dataSet: { testid: Handles.friendReport(user) },
    };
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
    if (status() !== 'friends') return [...sharing, block, report];
    return [
      ...sharing,
      {
        task: 'unfriend',
        label: t`Remove friend`,
        run: onRemove,
        dataSet: { testid: Handles.friendRemove(user) },
      },
      block,
      report,
    ];
  });
}
