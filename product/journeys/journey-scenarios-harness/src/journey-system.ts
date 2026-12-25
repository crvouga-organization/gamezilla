// @io-wall-ok storage

import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { SystemCore } from '@platform/test-runtime-shared/registry';
import {
  attachSystemRegistry,
  getSystemRegistry,
} from '@platform/test-runtime-shared/registry';
import type { Run } from '@platform/test-runtime-shared/run-types';
import {
  APP_COMPOSITION,
  APP_SYSTEM,
} from '@product/app-shell-harness/app-composition';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { registerHarnessGames } from '@product/game-session-harness/harness-game-of';
import {
  ensureActor,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { clientIdGenerator } from '@product/test-world-harness/client-env';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { productExtra } from '@product/test-world-harness/harness';
import { prepareOpenHarness } from '@product/test-world-harness/open-harness';
import { productInvariants } from '@product/test-world-harness/product-invariants';
import fc from 'fast-check';
import { signInOn } from './account-commands';
import { DEVICES, withoutNames } from './cast';
import { takeTurn } from './errands';
import { aliceAsksBob, bobAccepts } from './friend-commands';
import { startGameOn } from './game-commands';
import type { SpaceFacts } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { openWorld, worldOf } from './journey-world';
import { waitPatiently } from './patient-driver';
import { PLAYABLE_GAMES } from './playable-games';
import { joinSpaceOn, startSpaceOn } from './space-commands';

export const START_STATES = [
  'guests',
  'strangers',
  'together',
  'friends',
  'playing',
  'asked',
] as const;
export type StartState = (typeof START_STATES)[number];

type Start = { readonly state: number; readonly game: number };

export function startingAs(
  states: readonly StartState[]
): fc.Arbitrary<JsonValue> {
  return fc.record({
    state: fc.constantFrom(...states.map((one) => START_STATES.indexOf(one))),
    game: fc.nat({ max: PLAYABLE_GAMES.length - 1 }),
  });
}

function readStart(input: unknown): Start {
  if (typeof input !== 'object' || input === null) return { state: 0, game: 0 };
  const state = 'state' in input ? Number(input.state) : 0;
  const game = 'game' in input ? Number(input.game) : 0;
  return { state, game };
}

type Arrival = (
  s: ProductHarness,
  world: JourneyWorld,
  start: Start
) => Promise<void>;

const bothArrive: Arrival = async (s, { model }) => {
  for (const device of ['alice', 'bob'] as const) {
    await ensureActor(s, device);
    model.devices[device].app = 'open';
  }
};

const bothSignIn: Arrival = async (s, world) => {
  await signInOn(s, world, 'alice', 'alice');
  await signInOn(s, world, 'bob', 'bob');
};

const firstSpace = ({ model }: JourneyWorld): SpaceFacts =>
  present(model.spaces[0], "alice's space");

const aliceHosts: Arrival = (s, world) => startSpaceOn(s, world, 'alice');

const bobJoins: Arrival = (s, world) =>
  joinSpaceOn(s, world, 'bob', firstSpace(world));

const theyPlay: Arrival = (s, world, { game }) =>
  startGameOn(s, world, {
    host: 'alice',
    guest: 'bob',
    space: firstSpace(world),
    gameIndex: game,
  });

const ARRIVALS: Readonly<Record<StartState, readonly Arrival[]>> = {
  guests: [bothArrive],
  strangers: [bothSignIn],
  together: [aliceHosts, bobJoins],
  friends: [bothSignIn, aliceAsksBob, bobAccepts],
  playing: [aliceHosts, bobJoins, theyPlay],
  asked: [bothSignIn, aliceAsksBob],
};

async function arrive(
  s: ProductHarness,
  world: JourneyWorld,
  start: Start
): Promise<void> {
  const state = START_STATES[start.state] ?? 'guests';
  for (const step of ARRIVALS[state])
    await takeTurn(s, 'start', () => step(s, world, start));
  const [trouble] = world.trouble;
  if (trouble !== undefined)
    throw new Error(
      `starting as ${state}: ${trouble.device} failed at ${trouble.doing}: ${trouble.message}`
    );
}

function isRealBrowser(s: ProductHarness): boolean {
  return productExtra(s).ui.kind === 'bun-webview';
}

async function handOutNewDevices({ harness }: ProductHarness): Promise<void> {
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();
  for (const device of DEVICES) {
    const env = await harness.client(device);
    Object.assign(env, { createId: clientIdGenerator(env.seed, device) });
  }
}

registerHarnessGames(APP_COMPOSITION, HARNESS_GAMES);

export const JOURNEY_SYSTEM: SystemCore<ProductHarness, unknown> = {
  ...APP_SYSTEM,
  name: 'journeys',
  create: async (session, input: unknown) => {
    const s = await APP_SYSTEM.create(session, undefined);
    if (!isRealBrowser(s)) {
      await s.harness.spawnServer();
      await handOutNewDevices(s);
    }
    openWorld(s, input);
    waitPatiently(s);
    return s;
  },
};

const LOOKS_AT_EVERYONE = 'noErrorBoundary';

const registry = getSystemRegistry(APP_SYSTEM);
attachSystemRegistry(JOURNEY_SYSTEM, {
  ...registry,
  properties: registry.properties.toSorted(
    (one, other) =>
      Number(one.name === LOOKS_AT_EVERYONE) -
      Number(other.name === LOOKS_AT_EVERYONE)
  ),
});

export const STEP_INVARIANTS: readonly SystemInvariant<ProductHarness>[] = [
  ...productInvariants(JOURNEY_SYSTEM),
  {
    id: 'app.offered-actions-finish',
    timing: 'step',
    needs: [],
    trust: 'proven',
    contract:
      'On a working connection, what the app offers a person to do can be done.',
    domain: 'ui',
    guarantee: 'liveness',
    scope: 'every gesture on an undisturbed device that nobody interferes with',
    severity: 'high',
    evidence: 'the device, what the person was doing and where it stopped',
    basis: 'product/journeys/specs/critical-journeys.feature',
    check: ({ surface }) => {
      const [trouble] = worldOf(surface).trouble;
      if (trouble !== undefined)
        throw new BrokenContract(
          `what ${trouble.command} offered could not be finished: ${withoutNames(trouble.message)}`,
          `${trouble.device} was ${trouble.doing}: ${trouble.message}`
        );
    },
  },
];

const reachStart = scenarioAction({
  name: 'reachStart',
  act: async (s) => {
    const world = worldOf(s);
    await arrive(s, world, readStart(world.start));
  },
});

export async function prepareJourney(run: Run<ProductHarness>): Promise<void> {
  await prepareOpenHarness(run, {});
  await run.apply(reachStart);
}
