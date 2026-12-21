import { createLazyRoomServerDurableObject } from '@libs/room-app-server-ts/lazy-room-server-durable-object';
import type { AuthorityIndexNamespace } from '@libs/room-app-shared-ts/authority-index';
import { SPACE_ROOM_MODULE_NAME } from '@libs/sub-shared-ts/room-schema';

export const SPACE_ROOM_AUTHORITY_GRANT = 'spaces:run-room';

async function loadRoomServerClass() {
  const { createRoomServerWithTelemetry } = await import('./room-boot');
  return createRoomServerWithTelemetry();
}

export const RoomServer = createLazyRoomServerDurableObject<{
  readonly ROOM?: AuthorityIndexNamespace;
}>(loadRoomServerClass, {
  isKnownModule: (moduleName) => moduleName === SPACE_ROOM_MODULE_NAME,
  hasAuthorityGrants: (moduleName, grants) =>
    moduleName === SPACE_ROOM_MODULE_NAME &&
    grants.includes(SPACE_ROOM_AUTHORITY_GRANT),
  onAuthorityChange: async (env, topic, online) => {
    const { notifyRoomAuthority } = await import(
      '@libs/room-app-shared-ts/create-room-service'
    );
    await notifyRoomAuthority(env.ROOM, topic, online);
  },
});
