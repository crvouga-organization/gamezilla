import type { DoAlarmHub } from '@platform/room-adapter-durable-object-shared/do-schedule';
import { roomDoKeyNs } from '@platform/room-adapter-durable-object-shared/storage-keys';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type { RoomModuleName } from '@platform/room-shared/types';

export async function startSavedRoomModules(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly moduleNames: Iterable<RoomModuleName>;
  readonly hasServer: (moduleName: RoomModuleName) => boolean;
  readonly recordRead: (moduleName: RoomModuleName) => void;
  readonly open: (moduleName: RoomModuleName, topic: string) => Promise<void>;
}): Promise<readonly RoomModuleName[]> {
  const started: RoomModuleName[] = [];
  for (const moduleName of args.moduleNames) {
    if (args.hasServer(moduleName)) continue;
    args.recordRead(moduleName);
    const topic = await args.ctx.storage.get<string>(
      roomDoKeyNs(moduleName).topic
    );
    if (typeof topic !== 'string' || topic.length === 0) continue;
    await args.open(moduleName, topic);
    started.push(moduleName);
  }
  return started;
}

export async function pruneOrphanedSavedTopics(args: {
  readonly ctx: DurableObjectInstanceState;
  readonly savedModules: readonly RoomModuleName[];
  readonly lastSeqOf: (moduleName: RoomModuleName) => number | undefined;
  readonly alarmHub: Pick<DoAlarmHub, 'hasNeeded'>;
}): Promise<void> {
  let deletedAny = false;
  for (const moduleName of args.savedModules) {
    if (
      args.lastSeqOf(moduleName) !== 0 ||
      args.alarmHub.hasNeeded(moduleName) ||
      args.ctx.getWebSockets(moduleName).length > 0
    ) {
      continue;
    }
    await args.ctx.storage.delete(roomDoKeyNs(moduleName).topic);
    deletedAny = true;
  }
  if (deletedAny && (await args.ctx.storage.list({ limit: 1 })).size === 0) {
    await args.ctx.storage.deleteAll();
  }
}
