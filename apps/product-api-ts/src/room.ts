import { createLazyRoomServerDurableObject } from '@libs/room-app-server-ts/lazy-room-server-durable-object';

async function loadRoomServerClass() {
  const { createRoomServerWithTelemetry } = await import('./room-boot');
  return createRoomServerWithTelemetry();
}

export const RoomServer =
  createLazyRoomServerDurableObject(loadRoomServerClass);
