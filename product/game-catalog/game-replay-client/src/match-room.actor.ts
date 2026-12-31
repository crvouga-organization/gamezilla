import { registeredRoomActorEntry } from '@platform/room-client/room-actor';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { createMatchRoomModule } from '@product/game-session-shared/simulation-match-input';

export default registeredRoomActorEntry(
  'match-room',
  JSON.stringify(TURN_GAMES.games.map((game) => game.rules.id)),
  () => createMatchRoomModule(TURN_GAMES)
);
