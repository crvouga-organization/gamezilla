import { present } from '@platform/assert-shared/present';
import { actorEntry } from '@platform/async-shared/actor';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { lightCyclesDuelShared } from '@product/light-cycles-shared/light-cycles-game';

export default actorEntry(
  simulationActor(
    'light-cycles-simulation',
    present(
      lightCyclesDuelShared.registration.simulation,
      'light-cycles simulation'
    )
  )
);
