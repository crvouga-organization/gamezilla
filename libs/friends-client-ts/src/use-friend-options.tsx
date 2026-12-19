import type { ReportReason } from '@libs/friends-shared-ts/block-user-mutation';
import type { FriendshipStatus } from '@libs/friends-shared-ts/friends-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Option } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { type Accessor, createMemo } from 'solid-js';

type FriendOptions = {
  readonly status: Accessor<FriendshipStatus>;
  readonly onRemove: () => void;
  readonly onBlock: (reason?: ReportReason) => void;
  readonly username: Accessor<string>;
  readonly onShare: Accessor<(() => void) | undefined>;
};

export function useFriendOptions({
  status,
  onRemove,
  onBlock,
  username,
  onShare,
}: FriendOptions) {
  const { t } = useLingui();

  return createMemo((): Option[] => {
    const user = username();
    const block: Option = {
      task: 'block',
      label: t`Block`,
      run: () => onBlock(),
      dataSet: { testid: Handles.friendBlock(user) },
    };
    if (status() === 'blocked_by_me' || status() === 'blocked_by_them') {
      return [];
    }
    const report = (reason: ReportReason, label: string): Option => ({
      task: 'block',
      reportReason: reason,
      label,
      run: () => onBlock(reason),
      dataSet: { testid: Handles.friendReport(user, reason) },
    });
    const reports = [
      report('content', t`Report offensive content and block`),
      report('harassment', t`Report harassment and block`),
      report('spam', t`Report spam and block`),
    ];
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
    if (status() !== 'friends') return [...sharing, block, ...reports];
    return [
      ...sharing,
      {
        task: 'unfriend',
        label: t`Remove friend`,
        run: onRemove,
        dataSet: { testid: Handles.friendRemove(user) },
      },
      block,
      ...reports,
    ];
  });
}
