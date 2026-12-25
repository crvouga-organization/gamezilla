import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import {
  anyPick,
  chosen,
  nextPick,
  pickBelow,
} from '@product/game-scenarios-harness/draws';
import { rulesPackages } from '@product/game-scenarios-harness/rules-packages';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import { arcadeOptions, MATCH_INPUTS, matchChoice } from './arcade-words';
import type {
  OnlineDevice,
  OnlineFault,
  OnlineMatch,
  OnlineRule,
} from './online-match';
import { letTimePass, openOnlineMatch, press, rejoin } from './online-match';

const LATENCIES_MS = [5, 20, 40, 80, 150, 250, 400] as const;
const FAR_MS = 100;
const CALM_MS = 20;
const SETTLING_MS = 2_000;

function going({ broken, finished }: OnlineMatch): boolean {
  return broken.size === 0 && !finished;
}

function player({ devices }: OnlineMatch, seat: number): OnlineDevice {
  return chosen(
    devices.filter(({ side }) => side !== null),
    seat
  );
}

const wait = defineAction<OnlineMatch, [number]>({
  name: 'wait',
  enabled: going,
  weight: 2,
  sample: () => (rng) => [1 + (anyPick(rng) % 600)],
  act: letTimePass,
});

const steer = defineAction<OnlineMatch, [number, number]>({
  name: 'steer',
  enabled: going,
  weight: 2,
  sample: () => (rng) => [anyPick(rng) % 4, anyPick(rng)],
  act: (match, seat, pick) => {
    press(match, player(match, seat), pick);
  },
});

const steerQuickly = defineAction<
  OnlineMatch,
  [number, number, number, number]
>({
  name: 'steerQuickly',
  enabled: going,
  weight: 5,
  sample: () => (rng) => [
    anyPick(rng) % 4,
    anyPick(rng),
    2 + (anyPick(rng) % 7),
    anyPick(rng) % 120,
  ],
  act: (match, ...[seat, pick, times, gapMs]) => {
    const device = player(match, seat);
    let next = pick;
    for (let turn = 0; turn < times && going(match); turn += 1) {
      press(match, device, next);
      next = nextPick(next);
      letTimePass(match, gapMs);
    }
  },
});

const travel = defineAction<OnlineMatch, [number, number, number]>({
  name: 'travel',
  enabled: going,
  weight: 3,
  sample: () => (rng) => [
    anyPick(rng) % 5,
    pickBelow(LATENCIES_MS.length, anyPick(rng)),
    anyPick(rng) % 40,
  ],
  act: ({ devices }, index, latency, jitterMs) => {
    const { line } = chosen(devices, index);
    line.latencyMs = chosen(LATENCIES_MS, latency);
    line.jitterMs = jitterMs;
  },
});

const freezeScreen = defineAction<OnlineMatch, [number, number]>({
  name: 'freezeScreen',
  enabled: going,
  weight: 1,
  sample: () => (rng) => [anyPick(rng) % 5, 20 + (anyPick(rng) % 700)],
  act: ({ devices, clock }, index, ms) => {
    chosen(devices, index).frozenUntil = clock.now() + ms;
  },
});

const comeBack = defineAction<OnlineMatch, [number]>({
  name: 'comeBack',
  enabled: going,
  weight: 0.7,
  sample: () => (rng) => [anyPick(rng) % 5],
  act: (match, index) => {
    rejoin(match, chosen(match.devices, index));
  },
});

type Claim = Pick<
  SystemInvariant<OnlineMatch>,
  'contract' | 'severity' | 'evidence' | 'basis' | 'trust'
>;

function onlineInvariant(
  rule: OnlineRule,
  about: Claim
): SystemInvariant<OnlineMatch> {
  return {
    ...about,
    id: `online.${rule}`,
    domain: 'multiplayer',
    guarantee: 'safety',
    scope: 'one match: its server and the device of every player and a watcher',
    timing: 'step',
    needs: [],
    check: ({ surface }) => {
      const breach = surface.broken.get(rule);
      if (breach !== undefined)
        throw new BrokenContract(breach.claim, breach.evidence);
    },
  };
}

function deviceBehind(match: OnlineMatch): string | null {
  const positions = new Set(match.told.values());
  for (const { name, replica } of match.devices) {
    if (replica.isStale()) return `${name} waits for news`;
    const position = replica.confirmedPosition();
    if (position === null || !positions.has(position))
      return `${name} shows ${String(position)}`;
  }
  return null;
}

const ONLINE_INVARIANTS: readonly SystemInvariant<OnlineMatch>[] = [
  onlineInvariant('steering-counts-in-order', {
    contract:
      'Everything a player steers and the server takes counts once, in the order the player did it.',
    severity: 'high',
    evidence: 'the turn that did not count and the one that took its place',
    basis:
      'product/games/light-cycles/specs/light-cycles-riding.feature: two quick turns take effect one step after the other',
    trust: 'proven',
  }),
  onlineInvariant('predictions-come-true', {
    contract:
      'A device that is told what everybody steers computes the same game as the server. It corrects itself only for an input of its own that came too late or was refused, and after coming back.',
    severity: 'medium',
    evidence: 'the device and the moment',
    basis: 'product/play/game-simulation-shared/src/simulation-replica.ts',
    trust: 'provisional',
  }),
  onlineInvariant('time-on-screen-never-runs-back', {
    contract:
      'The match on a screen only moves forward, whatever the network does and after coming back.',
    severity: 'medium',
    evidence: 'the two moments the screen showed',
    basis:
      'product/play/game-session-harness/tests/live-network-regression.test.ts',
    trust: 'provisional',
  }),
  {
    id: 'online.everybody-ends-up-in-the-same-game',
    contract:
      'Soon after the network has calmed down, every player and every watcher holds the match of the server.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every device and the server',
    timing: 'settled',
    severity: 'high',
    evidence: 'the device and what it holds',
    basis: 'product/games/pong/specs/pong-shared-control.feature',
    needs: [],
    trust: 'proven',
    check: ({ surface }) => {
      const behind = deviceBehind(surface);
      if (behind !== null)
        throw new BrokenContract(
          'a device does not hold the match of the server',
          behind
        );
    },
  },
];

function outline({
  devices,
  engine,
  finished,
  simulation,
  clock,
}: OnlineMatch): Readonly<Record<string, unknown>> {
  return {
    phase: simulation.phase?.(engine.current()) ?? 'running',
    finished,
    seconds: Math.floor(clock.now() / 1000),
    lines: devices
      .map(({ line: { latencyMs } }) => (latencyMs > FAR_MS ? 'far' : 'near'))
      .join(' '),
    waiting: devices.filter(({ replica }) => replica.isStale()).length,
    corrected: devices.filter(({ corrections }) => corrections > 0).length,
  };
}

function calmDown(match: OnlineMatch): void {
  for (const { line } of match.devices) {
    line.latencyMs = CALM_MS;
    line.jitterMs = 0;
  }
  letTimePass(match, SETTLING_MS);
}

export function onlineTarget(
  game: SimulationHarnessGame,
  { fault = {}, suffix = '' }: { fault?: OnlineFault; suffix?: string } = {}
): SystemTarget<OnlineMatch> {
  const words = arcadeOptions(game);
  const { id, registration } = game.shared;
  return systemTarget<OnlineMatch>({
    id: `games/${id}/online${suffix}`,
    title: `${game.label}: one match between devices over changing networks`,
    domain: 'multiplayer',
    sources: [
      'product/play/game-simulation-shared',
      'product/play/game-session-shared',
      ...rulesPackages(registration.rules),
    ],
    mechanisms: ['invariant', 'differential', 'fault-injection'],
    simulation:
      'The production server loop and the production device logic talk over lines that keep the order and lose nothing. Screens refresh and time passes on a virtual clock.',
    system: defineSystem<OnlineMatch, unknown>({
      name: `online-${id}`,
      create: (_session, args) =>
        openOnlineMatch(game, fault, matchChoice(words, args)),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: [wait, steer, steerQuickly, travel, freezeScreen, comeBack],
    }),
    faults: {
      travel: {
        fault: 'latency',
        boundary: 'network',
        level: 'ordinary',
        contract: 'A player can be anywhere and change the network meanwhile.',
      },
    },
    invariants: ONLINE_INVARIANTS,
    inputs: MATCH_INPUTS,
    observe: outline,
    settle: ({ surface }) => calmDown(surface),
    maxSteps: 24,
  });
}
