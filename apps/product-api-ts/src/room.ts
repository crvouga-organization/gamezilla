import { createLazyRoomServerDurableObject } from '@libs/room-app-server-ts/lazy-room-server-durable-object';
import type { RoomWorkerEnv } from './room-boot';

const SPACE_AUTHORITY_GRANT = 'spaces:run-room';

async function loadRoomServerClass() {
  const { createRoomServerWithTelemetry } = await import('./room-boot');
  return createRoomServerWithTelemetry();
}

export const RoomServer = createLazyRoomServerDurableObject<RoomWorkerEnv>(
  loadRoomServerClass,
  {
    hasAuthorityGrants: (moduleName, grants) =>
      moduleName === 'space'
        ? grants.includes(SPACE_AUTHORITY_GRANT)
        : undefined,
    onAuthorityChange: async (env, topic, online) => {
      if (env.PUBSUB_HUB === undefined) return;
      const { reportRoomAuthority } = await import(
        '@libs/room-app-server-ts/room-authority-hub'
      );
      await reportRoomAuthority(env.PUBSUB_HUB, topic, online);
    },
  }
);
