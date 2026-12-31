import { RoomClientsProvider } from '@platform/room-client/room-clients-context';
import { SPACE_ROOM_MODULE_NAME } from '@product/spaces-shared/space-room-topic';
import type { JSX } from '@solidjs/web';
import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { useSpaceOpenRoomEntries } from './space-open-rooms-store';

export function SpaceGameSessionEffects(): JSX.Element {
  const rooms = useSpaceOpenRoomEntries();
  const games = useGamesRegistry();
  const entries = createMemo(() => [...rooms().values()]);
  return (
    <For each={entries()}>
      {(entry) => (
        <RoomClientsProvider
          rooms={new Map([[SPACE_ROOM_MODULE_NAME, entry.room]])}
        >
          <For each={games}>
            {(game) => (
              <Show when={game.SessionEffects} keyed>
                {(Effects) => (
                  <Loading fallback={null}>
                    <Errored fallback={() => null}>
                      <Effects />
                    </Errored>
                  </Loading>
                )}
              </Show>
            )}
          </For>
        </RoomClientsProvider>
      )}
    </For>
  );
}
