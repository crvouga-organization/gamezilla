import { actorEntry } from '@platform/actor-shared/actor';
import { present } from '@platform/assert-shared/present';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { pongGameShared } from './pong-game';

export default actorEntry(
  simulationActor(
    'pong-simulation',
    present(pongGameShared.registration.simulation, 'pong simulation')
  )
);
