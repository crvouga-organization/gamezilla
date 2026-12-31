import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import {
  FILES_ARE,
  START_STATES,
} from '@product/journey-scenarios-harness/journey-system';
import {
  filesGetLost,
  OUTAGE_COMMANDS,
  recoverAndLook,
} from '@product/journey-scenarios-harness/outages';
import { PLAYABLE_GAMES } from '@product/journey-scenarios-harness/playable-games';
import type {
  Alterations,
  JourneyPart,
} from '@product/journey-scenarios-harness/targets';
import {
  targetFor,
  WHEN_SIMULATED,
} from '@product/journey-scenarios-harness/targets';
import fc from 'fast-check';
import { isWanderArgument, WANDER_COMMANDS } from './wander-commands';
import {
  lookAtEveryPage,
  observePages,
  WANDER_INVARIANTS,
} from './wander-invariants';
import { WANDER_SYSTEM } from './wander-system';

const MOST_GESTURES = 40;

const oneOf = ({ length }: readonly unknown[]) => fc.nat({ max: length - 1 });

const ANYWHERE: JourneyPart = {
  id: 'journeys/anywhere',
  title: 'Several people tap, type and go anywhere in the app',
  commands: WANDER_COMMANDS,
  outages: [...OUTAGE_COMMANDS, filesGetLost],
  starts: START_STATES,
  invariants: WANDER_INVARIANTS,
  differs: {
    system: WANDER_SYSTEM,
    mechanisms: ['property-based', 'invariant', 'fault-injection'],
    runtimes: { 'in-process': 'in-process' },
    gaps: { 'in-process': WHEN_SIMULATED },
    accepts: ({ args }) => args.every(isWanderArgument),
    inputs: fc.record({
      state: oneOf(START_STATES),
      game: oneOf(PLAYABLE_GAMES),
      files: oneOf(FILES_ARE),
    }),
    observe: observePages,
    settle: (probe) => recoverAndLook(probe, lookAtEveryPage),
    maxSteps: MOST_GESTURES,
  },
};

export function anywhereTarget(alterations: Alterations = {}): ScenarioTarget {
  return targetFor(ANYWHERE, alterations);
}

export const WANDER_TARGETS: readonly ScenarioTarget[] = [anywhereTarget()];
