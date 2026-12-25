import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import fc from 'fast-check';

export type RoomArgs = {
  readonly clientCount: number;
  readonly mildFaults: boolean;
};

export const ROOM_ARGS: RoomArgs = { clientCount: 0, mildFaults: false };

function arbRoomArgs(): fc.Arbitrary<RoomArgs> {
  return fc.record({
    clientCount: fc.integer({ min: 2, max: 3 }),
    mildFaults: fc.boolean(),
  });
}

export const ROOM_DRAW = () => gen(arbRoomArgs());
