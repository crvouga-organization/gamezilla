import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { RoomArgs } from './args';
import { ROOM_ARGS, ROOM_DRAW } from './args';
import type { BootRoomOpts } from './boot';
import {
  bootRoomHarness,
  ROOM_LIBRARY_PROPERTIES,
  roomSystemCatalog,
} from './boot';
import { exampleApp } from './example-app-app';
import { readOwner } from './game-room';
import type { RoomHarness } from './harness';
import { serverCrashed } from './observations';
import type { RoomApp } from './scenario-app';

const ownerStable = defineProperty<RoomHarness, { owner: string | null }>({
  name: 'ownerStable',
  setup: () => ({ owner: null }),
  check: async (s, model) => {
    if (serverCrashed(s)) return model;
    const owner = readOwner(await s.kit.serverSnapshot());
    if (model.owner !== null && owner !== model.owner) {
      throw new BrokenContract(
        'owner moved',
        `from ${model.owner} to ${String(owner)}`
      );
    }
    return { owner: owner ?? model.owner };
  },
});

export type RoomVariant = {
  readonly name: string;
  readonly app: RoomApp;
  readonly open?: () => BootRoomOpts;
};

export function roomSystemOf({ name, app, open }: RoomVariant) {
  return defineSystem<RoomHarness, RoomArgs>({
    name,
    args: ROOM_ARGS,
    sample: ROOM_DRAW,
    create: (session, args) => bootRoomHarness(session, app, args, open?.()),
    ...roomSystemCatalog(app),
    properties: [...ROOM_LIBRARY_PROPERTIES, ownerStable],
  });
}

export const exampleSystem = roomSystemOf({
  name: 'room.example-app',
  app: exampleApp,
});
