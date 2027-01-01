import type { KeptRoomStore } from '@platform/room-server/kept-rooms';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import {
  eraseKeptRoomInSql,
  readKeptRoomFromSql,
  writeKeptRoomToSql,
} from '@product/spaces-shared/kept-rooms';

export function createSpacesKeptRoomStore(
  db: SqlTx,
  clock: { readonly now: () => number },
  createId: () => string = () => crypto.randomUUID()
): KeptRoomStore {
  return {
    read: (topic) => readKeptRoomFromSql(db, topic),
    put: async (topic, state) => {
      await writeKeptRoomToSql(db, {
        topic,
        state,
        nowIso: new Date(clock.now()).toISOString(),
        createId,
      });
    },
    eraseIdentity: async (topic, erasure) => {
      await eraseKeptRoomInSql(
        db,
        topic,
        erasure,
        new Date(clock.now()).toISOString()
      );
    },
  };
}
