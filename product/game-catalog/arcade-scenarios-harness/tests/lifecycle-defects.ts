import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { connectSimulationRoomFixture } from '@product/game-session-harness/simulation-room-presentation';
import {
  LIGHT_CYCLES_LIFECYCLE_TARGET,
  lightCyclesLifecycleTarget,
} from '@product/light-cycles-harness/light-cycles-lifecycle-system';

export const LIFECYCLE_DEFECT: KnownDefect = {
  name: 'a replacement screen that stops rendering after the first live position',
  breaks: 'light-cycles.screens-resume',
  faulty: lightCyclesLifecycleTarget((game, options) => {
    let frozen = false;
    return connectSimulationRoomFixture(game, {
      ...options,
      changed: (view) => {
        if (frozen) return;
        options.changed(view);
        frozen =
          options.owner === 'alice' &&
          !view.paused &&
          !view.stale &&
          view.position !== null;
      },
    });
  }),
  correct: LIGHT_CYCLES_LIFECYCLE_TARGET,
};

export const LEFTOVER_DEFECT: KnownDefect = {
  name: 'a replacement screen that is never let go',
  breaks: 'light-cycles.room-resources',
  faulty: lightCyclesLifecycleTarget((game, options) => ({
    ...connectSimulationRoomFixture(game, options),
    dispose: () => undefined,
  })),
  correct: LIGHT_CYCLES_LIFECYCLE_TARGET,
};
