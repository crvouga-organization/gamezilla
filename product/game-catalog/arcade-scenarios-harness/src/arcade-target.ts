import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { rulesPackages } from '@product/game-scenarios-harness/rules-packages';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import { ARCADE_ACTIONS, going } from './arcade-actions';
import type { ArcadeLaw } from './arcade-invariants';
import { ARCADE_INVARIANTS } from './arcade-invariants';
import type { ArcadeFault, ArcadeMatch } from './arcade-match';
import { openMatch, settleMatch } from './arcade-match';
import { arcadeOptions, MATCH_INPUTS, matchChoice } from './arcade-words';

export type ArcadeVariation = {
  readonly fault?: ArcadeFault;
  readonly suffix?: string;
  readonly laws?: readonly ArcadeLaw[];
};

const MATCH_FAULTS = {
  duplicateInput: {
    fault: 'message-duplication',
    level: 'ordinary',
    boundary: 'player to simulation server',
    contract:
      'A second copy of a pending input can arrive before the next tick.',
  },
  resume: {
    fault: 'process-restart',
    level: 'ordinary',
    boundary: 'simulation server',
    contract:
      'A server can restart from a saved snapshot with inputs still pending.',
  },
} as const;

const watchMatchFaults = directFaults((match: ArcadeMatch) => ({
  duplicateInput: {
    choices: going(match) ? match.pending.length : 0,
    evidence: match.duplicateInputs,
  },
  resume: { choices: going(match), evidence: match.twin },
}));

function observeMatch(match: ArcadeMatch) {
  return {
    tick: match.authority.committedTick(),
    phase: match.simulation.phase?.(match.authority.current()) ?? 'running',
    note: match.note,
    waiting: match.devices.reduce(
      (sum, { waiting }) => sum + waiting.length,
      0
    ),
    finished: match.outcome !== null,
  };
}

export function arcadeTarget(
  game: SimulationHarnessGame,
  { fault = {}, suffix = '', laws = [] }: ArcadeVariation = {}
): SystemTarget<ArcadeMatch> {
  const words = arcadeOptions(game);
  const leaves =
    game.shared.registration.simulation?.disconnection?.policy === 'continue';
  return systemTarget<ArcadeMatch>({
    id: `games/${game.shared.id}/match${suffix}`,
    title: `${game.label}: one match on a server and on every player’s device`,
    domain: 'gameplay',
    sources: [
      'product/play/game-simulation-shared',
      'platform/turn-game/turn-game-shared',
      ...rulesPackages(game.shared.registration.rules),
    ],
    mechanisms: [
      'invariant',
      'model-based',
      'metamorphic',
      'differential',
      'fault-injection',
    ],
    faults: MATCH_FAULTS,
    watchFaults: watchMatchFaults,
    simulation:
      'Inputs reach the devices after a number of ticks instead of through a network, and time only passes in whole ticks.',
    system: defineSystem<ArcadeMatch, unknown>({
      name: `match-${game.shared.id}`,
      create: (_session, args) =>
        openMatch(
          game,
          fault,
          matchChoice(words, args),
          laws.flatMap(({ rule }) => rule ?? [])
        ),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: ARCADE_ACTIONS.filter(({ name }) => name !== 'leave' || leaves),
    }),
    invariants: [
      ...ARCADE_INVARIANTS,
      ...laws.map(({ invariant }) => invariant),
    ],
    inputs: MATCH_INPUTS,
    observe: observeMatch,
    settle: ({ surface }) => settleMatch(surface),
    maxSteps: 20,
  });
}
