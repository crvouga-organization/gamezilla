import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useDeviceId } from '@libs/auth-client-ts/use-device-id';
import { type Accessor, createMemo } from 'solid-js';
import { useCurrentSpaceIds } from './use-current-space-ids';

export function useSpaceMiniplayerReading(): {
  readonly spaceIds: Accessor<string[]>;
  readonly answered: Accessor<boolean>;
} {
  const current = useCurrentSpaceIds();
  const myId = useMyId();
  const deviceId = useDeviceId();
  const spaceIds = createMemo(() => {
    if (current.isLoading() || current.entries().length === 0) {
      return [];
    }
    return current.entries().map((e) => e.spaceId);
  });
  const answered = createMemo(
    () => myId().length > 0 && deviceId().length > 0 && !current.isLoading()
  );
  return { spaceIds, answered };
}
