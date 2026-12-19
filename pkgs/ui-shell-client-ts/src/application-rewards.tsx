import {
  type RewardProvider,
  RewardProviderRoot,
} from '@pkgs/device-client-ts/solid';
import { webRewards } from '@pkgs/device-client-ts/wall-h5-reward';
import type { ParentProps } from 'solid-js';

export function ApplicationRewards(
  props: ParentProps<{
    readonly platform:
      | { readonly rewards: RewardProvider | undefined }
      | undefined;
  }>
) {
  const player = props.platform
    ? props.platform.rewards
    : webRewards(() => document.createElement('script'));
  return (
    <RewardProviderRoot value={player}>{props.children}</RewardProviderRoot>
  );
}
