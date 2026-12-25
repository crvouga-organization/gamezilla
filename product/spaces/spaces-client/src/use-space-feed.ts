import { useNamedRoomLog } from '@platform/room-client/room-clients-context';
import type { LogEntry } from '@platform/room-shared/types';
import {
  createSpaceFeed,
  type SpaceFeedItem,
} from '@product/spaces-shared/space-feed';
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
