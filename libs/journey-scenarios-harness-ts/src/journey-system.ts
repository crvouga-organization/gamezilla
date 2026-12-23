// @io-wall-ok storage
import { registerHarnessGames } from '@libs/game-session-harness-ts/harness-game-of';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { ensureActor, scenarioAction } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { productExtra } from '@libs/harness-ts/harness';
import { prepareOpenHarness } from '@libs/harness-ts/open-harness';
import {
  APP_COMPOSITION,
  APP_SYSTEM,
} from '@libs/runtime-harness-ts/app-composition';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import type { SystemCore } from '@pkgs/harness-root-shared-ts/registry';
import {
  attachSystemRegistry,
  getSystemRegistry,
} from '@pkgs/harness-root-shared-ts/registry';
import type { Run } from '@pkgs/harness-root-shared-ts/run-types';
import { createSeededCreateId } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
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
    const { random } = createSeededRng(`${String(env.seed)}:${device}`);
    Object.assign(env, { createId: createSeededCreateId(random) });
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

const STEP_CLAIMS: readonly Omit<
  SystemInvariant<ProductHarness>,
  'needs' | 'trust' | 'timing'
>[] = [
  {
    id: 'app.no-error-screen',
    property: 'noErrorBoundary',
    contract: 'No device ever falls back to the fatal error screen.',
    domain: 'ui',
    guarantee: 'safety',
    scope: 'every device, after every step',
    severity: 'critical',
    evidence: 'the device and the error it shows',
    basis: 'libs/harness-ts/src/define-product-system.ts',
  },
  {
    id: 'app.account-menu-stays-in-reach',
    property: 'globalActionMenuAlwaysVisible',
    contract:
      'The account menu, or the top bar of a space, is always on screen.',
    domain: 'ui',
    guarantee: 'safety',
    scope: 'the device in use, after every step',
    severity: 'high',
    evidence: 'the device and where it is',
    basis: 'libs/harness-ts/src/define-product-system.ts',
  },
  {
    id: 'app.search-answers',
    property: 'searchDoesNotHang',
    contract: 'A search always ends in results, nobody, or a reason.',
    domain: 'ui',
    guarantee: 'liveness',
    scope: 'the device in use, after every step',
    severity: 'medium',
    evidence: 'the device whose search is still loading',
    basis: 'libs/search-harness-ts/src/search-properties.ts',
  },
  {
    id: 'app.next-puzzle-differs',
    property: 'nextPuzzleDifferent',
    contract: 'Moving on to the next puzzle shows another puzzle.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'a device that moves on from a puzzle',
    severity: 'medium',
    evidence: 'the puzzle before and after',
    basis: 'libs/chess-puzzle-harness-ts/src/chess-properties.ts',
  },
  {
    id: 'app.offered-actions-finish',
    contract:
      'On a working connection, what the app offers a person to do can be done.',
    domain: 'ui',
    guarantee: 'liveness',
    scope: 'every gesture on an undisturbed device that nobody interferes with',
    severity: 'high',
    evidence: 'the device, what the person was doing and where it stopped',
    basis: 'specs/journeys/critical-journeys.feature',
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

export const STEP_INVARIANTS: readonly SystemInvariant<ProductHarness>[] =
  STEP_CLAIMS.map((claim) => ({
    ...claim,
    timing: 'step',
    needs: [],
    trust: 'proven',
  }));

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
