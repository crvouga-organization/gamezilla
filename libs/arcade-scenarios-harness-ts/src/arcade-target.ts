import { rulesPackages } from '@libs/game-scenarios-harness-ts/rules-packages';
import type { SimulationHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import {
  type SystemTarget,
  systemTarget,
} from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { ARCADE_ACTIONS } from './arcade-actions';
import type { ArcadeLaw } from './arcade-invariants';
import { ARCADE_INVARIANTS } from './arcade-invariants';
import type { ArcadeFault, ArcadeMatch } from './arcade-match';
import { openMatch } from './arcade-match';
import { arcadeOptions, MATCH_INPUTS, matchChoice } from './arcade-words';

export type ArcadeVariation = {
  readonly fault?: ArcadeFault;
  readonly suffix?: string;
  readonly laws?: readonly ArcadeLaw[];
};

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
      'libs/game-simulation-shared-ts',
      'pkgs/turn-game-shared-ts',
      ...rulesPackages(game.shared.registration.rules),
    ],
    mechanisms: ['invariant', 'model-based', 'metamorphic', 'differential'],
    simulation:
      'Inputs reach the devices after a number of ticks instead of through a network, and time only passes in whole ticks.',
    system: defineSystem<ArcadeMatch, unknown>({
      name: `match-${game.shared.id}`,
      create: (_session, args) =>
        openMatch(
          game,
          fault,
          matchChoice(words, args),
          laws.map(({ rule }) => rule)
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
    observe: (match) => ({
      tick: match.authority.committedTick(),
      phase: match.simulation.phase?.(match.authority.current()) ?? 'running',
      note: match.note,
      waiting: match.devices.reduce(
        (sum, { waiting }) => sum + waiting.length,
        0
      ),
      finished: match.outcome !== null,
    }),
    maxSteps: 20,
  });
}
