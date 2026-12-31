// @io-wall-ok process
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import {
  reportStrayErrors,
  type StrayErrors,
} from '@platform/test-runtime-shared/stray-errors';
import { refuseOutsideNetwork } from './outside-network';

const UNHEARD = ['unhandledRejection', 'uncaughtException'] as const;

export const PROCESS_ERRORS: StrayErrors = {
  listen: (hear) => {
    const report = (error: unknown): void => {
      hear(error);
    };
    for (const event of UNHEARD) process.on(event, report);
    return () => {
      for (const event of UNHEARD) process.off(event, report);
    };
  },
  settle: waitQuiescence,
};

export async function runPlayer(work: () => Promise<void>): Promise<never> {
  refuseOutsideNetwork();
  reportStrayErrors(PROCESS_ERRORS);
  await work();
  process.exit(0);
}
