import { registeredRoomActorEntry } from '@platform/room-client/room-actor';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { createMatchRoomModule } from '@product/game-session-shared/simulation-match-input';

import { gameRegistry } from './game-registry';

const rules = createTurnGames(
  gameRegistry.flatMap((game) =>
    game.registration === undefined ? [] : [game.registration]
  )
);

export default registeredRoomActorEntry(
  'match-room',
  JSON.stringify(rules.games.map((game) => game.rules.id)),
  () => createMatchRoomModule(rules)
);
