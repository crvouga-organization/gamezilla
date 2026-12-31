import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  LIVE_DELIVERY,
  LIVE_DELIVERY_TARGET,
  liveDeliverySystem,
} from '@product/game-session-harness/live-network-system';
import { sendingAnother } from './race-defects';

export const DELIVERY_DEFECTS: readonly KnownDefect[] = [
  {
    name: 'a room that tells the devices of the latest control twice',
    breaks: 'live-delivery.viewers-recover',
    faulty: systemTarget({
      ...LIVE_DELIVERY,
      id: 'services/live-delivery@tells-twice',
      system: liveDeliverySystem({
        module: (module) =>
          sendingAnother(module, (race) => ({
            ...race,
            inputs: [...race.inputs, ...race.inputs.slice(-1)],
          })),
      }),
    }),
    correct: LIVE_DELIVERY_TARGET,
  },
];
