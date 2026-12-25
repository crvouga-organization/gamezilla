import { Move, StartMatch } from '@pkgs/room-root-harness-ts/game-room';
import { interruptedRoomChange } from '../interrupted-room-change';
import { openRoom } from './room.steps';
import { Given } from './world';

Given(
  'White and Black started a match as the room became unavailable',
  async (w) => {
    await openRoom(w, ['white', 'black']);
    await interruptedRoomChange(
      w,
      'white',
      StartMatch({ whiteMs: 4000, blackMs: 4000 })
    );
  }
);

Given('White has moved as the room became unavailable', async (w) => {
  await interruptedRoomChange(w, 'white', Move({}));
});
