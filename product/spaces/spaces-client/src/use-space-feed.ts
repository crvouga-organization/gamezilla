import {
  createSpaceFeed,
  type SpaceFeedItem,
} from '@libs/spaces-shared-ts/space-feed';
import { useNamedRoomLog } from '@pkgs/room-root-client-ts/room-clients-context';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';
import { type Accessor, createMemo } from 'solid-js';
import { useOptionalSpaceModule } from './space-module-context';
import { SPACE_ROOM_NAME } from './use-space-room-selector';

export function useSpaceFeed(
  log: Accessor<readonly LogEntry[]> = useNamedRoomLog(SPACE_ROOM_NAME)
): Accessor<readonly SpaceFeedItem[]> {
  const feed = createMemo(() =>
    createSpaceFeed(useOptionalSpaceModule()?.feedProjectors)
  );
  return createMemo(() => feed()(log()));
}
