import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  createPostgresCluster,
  scheduleOn,
} from '@platform/storage-scenarios-harness/postgres-cluster';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { createRng } from '@platform/test-runtime-shared/rng';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { connectionTo } from '@product/command-contents-harness/connection';
import {
  dinosaurOptions,
  FIRST_PET,
} from '@product/permissions-shared/dinosaur';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { oneOf, recipeFor } from '@product/product-server-harness/arguments';
import type { Command } from '@product/product-server-harness/commands';
import {
  COMMANDS,
  commandNamed,
} from '@product/product-server-harness/commands';
import { inVirtualTime } from '@product/product-server-harness/in-virtual-time';
import {
  decisionOn,
  hasRight,
  RIGHTS,
  ROLES,
} from '@product/product-server-harness/rights';
import { NEWEST_ONE_IS_THE_STATE } from '@product/product-server-harness/rooms';
import { START_MS } from '@product/product-server-harness/starting-point';
import { acceptsStep } from '../src/accepted-steps';
import { COMMAND_STEPS } from '../src/actions';
import { argumentsAsOf } from '../src/envelopes';
import { HOUSEKEEPING } from '../src/housekeeping';
import { COMMAND_INVARIANTS } from '../src/invariants';
import { OTHERS_DECIDE } from '../src/rights-invariants';
import type { World } from '../src/world';
import { deviceNamed } from '../src/world';
import {
  ask,
  type Commands,
  openCommands,
  prepareFor,
  signInAll,
} from './command-script';

const REPOSITORY = join(import.meta.dir, '../../../..');
const RECIPES = 40;
const MOST_ROUNDS = 150;

const ALWAYS_REFUSED: ReadonlyMap<string, string> = new Map([
  ['applyEnsuredUsername', 'USERNAME_CHANGE_DISABLED'],
  ['toggleActivityReaction', 'REACTIONS_DISABLED'],
]);
const ACCEPTED_IN_MATCH_SCENARIOS: ReadonlyMap<string, string> = new Map([
  ['takeMultiplayerSeatBack', 'CHESS_SEAT_NOT_TAKEN'],
]);
const REFUSED_HERE: ReadonlyMap<string, string> = new Map([
  ...ALWAYS_REFUSED,
  ...ACCEPTED_IN_MATCH_SCENARIOS,
]);
const OPEN_TO_ALL = {
  accountPrivate: false,
  profileVisibility: 'everyone',
  locationVisibility: 'city',
  activityVisibility: 'everyone',
  friendsVisibility: 'everyone',
  matchesVisibility: 'everyone',
  statsVisibility: 'everyone',
  presenceVisibility: 'everyone',
  friendRequestsPolicy: 'everyone',
  discoverableInSearch: true,
  discoverableInRecommendations: true,
};
const COMES_AFTER: ReadonlyMap<string, string> = new Map([
  ['stopFindingChessOpponent', 'findChessOpponent'],
]);

async function answerTo(
  script: Commands,
  device: string,
  asked: { readonly name: string; readonly recipe: JsonValue }
): Promise<string> {
  const { answer, verdicts } = await ask(script, device, asked);
  const [verdict] = verdicts.values();
  return verdict?.code ?? verdict?.status ?? answer.text;
}

test('what every contract, right and role rests on exists', () => {
  const named = [
    ...COMMAND_INVARIANTS,
    ...Object.values(RIGHTS),
    ...Object.values(ROLES),
  ].map(({ basis }) => basis);
  expect(named.filter((path) => !existsSync(join(REPOSITORY, path)))).toEqual(
    []
  );
});

test('the arguments made for a command are arguments it takes', () => {
  const rng = createRng('arguments');
  const wrong = [...COMMANDS.values()].flatMap((command) =>
    Array.from({ length: RECIPES }, () => recipeFor(command, rng))
      .filter(
        (recipe) =>
          !acceptsStep({ action: command.name, args: ['ada', recipe] })
      )
      .map((recipe) => `${command.name} ${JSON.stringify(recipe)}`)
  );
  expect(wrong).toEqual([]);
});

test('board examples cover toggles and volume', () => {
  const command = commandNamed('updateProfileAppearance');
  const rng = createRng('board preferences');
  const draws = Array.from({ length: 200 }, () => recipeFor(command, rng));
  for (const key of ['chess:premoves', 'sound:muted', 'sound:volume'])
    expect(draws).toContainEqual({ board: { key, value: expect.any(String) } });
});

test('an argument of an unknown kind stops everything and says what to do', () => {
  const kind = (type: string, more: object = {}) => ({
    _zod: { def: { type, ...more } },
  });
  const command: Command = {
    ...commandNamed('renameSpace'),
    name: 'planSpace',
    schema: kind('object', { shape: { startsAt: kind('date') } }),
  };
  expect(() => recipeFor(command, createRng('unknown'))).toThrow(
    'a way to make the argument planSpace.startsAt, whose schema is of the kind "date": add the kind to KINDS in arguments.ts'
  );
});

async function askOnce(
  script: Commands,
  rng: Rng,
  name: string
): Promise<string> {
  const { name: device } = oneOf(
    rng,
    await script.read(({ point }) =>
      point.devices.filter((one) => hasRight(one, name))
    )
  );
  await prepareFor(script, name, device);
  const earlier = COMES_AFTER.get(name);
  if (earlier !== undefined)
    await answerTo(script, device, {
      name: earlier,
      recipe: recipeFor(commandNamed(earlier), rng),
    });
  const recipe = recipeFor(commandNamed(name), rng);
  return await answerTo(script, device, { name, recipe });
}

test('every command is accepted sooner or later: if not, extend starting-content.ts or the hints in commands.ts', async () => {
  const refused = new Map(
    [...COMMANDS.keys()].map((name) => [name, new Set<string>()])
  );
  const surprising = () =>
    [...refused].filter(([name]) => !REFUSED_HERE.has(name));
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    if (surprising().length === 0) break;
    await using script = await openCommands();
    const rng = createRng(`accepted ${String(round)}`);
    await signInAll(script);
    for (const [name, answers] of refused) {
      const answer = await askOnce(script, rng, name);
      if (answer === 'applied') refused.delete(name);
      else answers.add(answer);
    }
  }
  expect(surprising()).toEqual([]);
  expect(
    [...REFUSED_HERE].filter(
      ([name, reason]) => refused.get(name)?.has(reason) !== true
    )
  ).toEqual([]);
});

test('somebody with the right can still be refused by the person concerned', async () => {
  await using script = await openCommands();
  const { member } = await script.read((world) =>
    deviceNamed(world, 'moderator')
  );
  await ask(script, 'moderator', {
    name: 'updatePrivacySettings',
    recipe: { ...OPEN_TO_ALL, spaceInvitesPolicy: 'nobody' },
  });
  const { answer } = await ask(script, 'ada', {
    name: 'addSpaceUser',
    recipe: { spaceId: 'space-of-ada', userId: member },
  });
  expect([...OTHERS_DECIDE.keys()]).toEqual(['addSpaceUser']);
  expect(answer.text).toContain(
    String(OTHERS_DECIDE.get('addSpaceUser')?.right)
  );
});

test('board choices and resets are free while badges and pets require the relevant grant', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const change = (device: string, recipe: JsonValue) =>
    answerTo(script, device, { name: 'updateProfileAppearance', recipe });
  for (const device of ['ada', 'ada-tablet', 'guest', 'ben']) {
    const expected =
      device === 'ben'
        ? 'applied'
        : device === 'guest'
          ? 'requires_account'
          : 'not_granted';
    expect(
      await change(device, { board: { key: 'chess:theme', value: 'emerald' } })
    ).toBe('applied');
    expect(await change(device, { showBadge: true })).toBe(expected);
    expect(
      await change(device, {
        pet: {
          look: dinosaurOptions.parse(FIRST_PET.look),
          shared: true,
          name: 'Mochi',
        },
      })
    ).toBe(expected);
    expect(await change(device, { showBadge: false })).toBe('applied');
    expect(await change(device, { pet: null })).toBe('applied');
  }
});

test('a published badge grant applies across devices without granting pets', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const change = (device: string, recipe: JsonValue) =>
    answerTo(script, device, { name: 'updateProfileAppearance', recipe });
  const expiresAtMs = START_MS + 60_000;
  const publish = (accountId: string | null, value: boolean) =>
    answerTo(script, 'moderator', {
      name: 'publishAccessRules',
      recipe: {
        accountId,
        expectedRevision: 0,
        reason: 'Temporary access',
        change: {
          rules: { [PERMISSION.profileShowBadge]: { value, expiresAtMs } },
        },
      },
    });
  const badge = { showBadge: true };
  expect(await change('ada', badge)).toBe('not_granted');
  expect(await publish(null, true)).toBe('applied');
  expect(await change('ada-tablet', badge)).toBe('applied');
  expect(
    await change('ada', {
      pet: {
        look: dinosaurOptions.parse(FIRST_PET.look),
        shared: true,
        name: 'Mochi',
      },
    })
  ).toBe('not_granted');
  const { member } = await script.read((world) => deviceNamed(world, 'ada'));
  expect(await publish(member, false)).toBe('applied');
  expect(await change('ada', badge)).toBe('not_granted');
  expect(await change('cleo', badge)).toBe('applied');
  expect(await change('guest', badge)).toBe('requires_account');
  await script.advanceTime(60_000);
  expect(await change('cleo', badge)).toBe('not_granted');
  expect(await change('cleo', { showBadge: false })).toBe('applied');
});

const RETURN_URL = 'https://app.example.test/';
const A_MINUTE_MS = 60_000;
const TWO_HOURS_MS = 2 * 60 * 60_000;
const A_DAY_MS = 24 * 60 * 60_000;
const STOPS_DURING_THE_WORK = [15, 10, 20, 25] as const;
const FINISHED_GAME_OF_SOMEBODY_GONE = 3;

const gameNumber = (index: number): JsonValue => ({
  '#known multiplayer_game_id': index,
});

const housekeepingIn = ({ moments }: World): readonly string[] =>
  moments.flatMap((moment) =>
    moment.changes.flatMap((change) =>
      HOUSEKEEPING.filter(
        ({ table, isIt }) => table === change.table && isIt(change, moment)
      ).map(({ reason }) => reason)
    )
  );

type RoomWithAGame = {
  readonly state: readonly unknown[];
  readonly newest: unknown;
};

function roomsWithAGame({ stage }: World): readonly RoomWithAGame[] {
  return [...stage.place.rooms.image().values()].flatMap(
    ({ state, entries }) => {
      const events = entries.map(({ event }) => event);
      const newest = events.findLast(({ type }) =>
        NEWEST_ONE_IS_THE_STATE.has(type)
      );
      return newest === undefined
        ? []
        : [{ state: Object.values(state), newest: newest.payload }];
    }
  );
}

const ON_ONES_OWN = {
  requestId: { '#fresh': 0 },
  spaceId: { '#known hosted_space_id': 0 },
};

async function looksForAnOpponent(
  script: Commands,
  player: string
): Promise<void> {
  const searches = await answerTo(script, player, {
    name: 'findChessOpponent',
    recipe: { ...ON_ONES_OWN, timeControl: '3d' },
  });
  expect(searches).toBe('applied');
}

async function bothSearchAgain(
  script: Commands,
  opponents: readonly [string, string]
): Promise<void> {
  const [quitter] = opponents;
  const aborted = await answerTo(script, quitter, {
    name: 'abortMultiplayer',
    recipe: { ...ON_ONES_OWN, gameId: gameNumber(0) },
  });
  expect(aborted).toBe('applied');
  for (const player of opponents) await looksForAnOpponent(script, player);
}

async function oneGivesUp(
  script: Commands,
  searchers: readonly [string, string]
): Promise<void> {
  for (const player of searchers) {
    await looksForAnOpponent(script, player);
    await script.advanceTime(A_MINUTE_MS);
  }
}

async function letTimeRunOut(script: Commands, at: number): Promise<void> {
  const uploaded = await answerTo(script, 'moderator', {
    name: 'uploadCatalogueSource',
    recipe: { key: 'lichess', filename: 'puzzles.csv', file: { '#file': 0 } },
  });
  expect(uploaded).toBe('applied');
  await answerTo(script, 'ben', {
    name: 'openBillingPortal',
    recipe: { returnUrl: RETURN_URL },
  });
  await script.apply(COMMAND_STEPS.nextWorkerStops, at);
  await answerTo(script, 'cleo', {
    name: 'startCheckout',
    recipe: {
      currency: 'usd',
      priceKey: { '#known price_key': 0 },
      returnUrl: RETURN_URL,
    },
  });
  for (const waitMs of [TWO_HOURS_MS, A_DAY_MS]) {
    await script.advanceTime(waitMs);
    await answerTo(script, 'moderator', {
      name: 'observatory.watchLiveSession',
      recipe: { sessionId: { '#known live_session_id': 0 } },
    });
  }
  const cleosFinishedGameId = await script.read((world) =>
    argumentsAsOf(world, deviceNamed(world, 'visitor'), {
      recipe: gameNumber(FINISHED_GAME_OF_SOMEBODY_GONE),
    })
  );
  const sync = {
    name: 'synchronizeLiveMatch',
    recipe: { gameId: cleosFinishedGameId, requestId: { '#fresh': 0 } },
  };
  expect(await answerTo(script, 'visitor', sync)).toBe(
    'CHESS_GAME_UNAVAILABLE'
  );
  expect(await answerTo(script, 'cleo', sync)).toBe('applied');
  await bothSearchAgain(script, ['guest', 'visitor']);
  await oneGivesUp(script, ['cleo', 'moderator']);
}

test('the server still tidies up in every way that HOUSEKEEPING names: if not, take that way out of cases.ts', async () => {
  const missing = new Set(HOUSEKEEPING.map(({ reason }) => reason));
  for (const at of STOPS_DURING_THE_WORK) {
    if (missing.size === 0) break;
    await using script = await openCommands();
    await letTimeRunOut(script, at);
    for (const reason of await script.read(housekeepingIn))
      missing.delete(reason);
  }
  expect([...missing]).toEqual([]);
});

test('the state of a room holds what its newest event about the game carries', async () => {
  await using script = await openCommands();
  const answer = await answerTo(script, 'ada', {
    name: 'offerMultiplayerDraw',
    recipe: {
      gameId: gameNumber(0),
      requestId: { '#fresh': 0 },
      spaceId: { '#known space_id': 0 },
    },
  });
  expect(answer).toBe('applied');
  const rooms = await script.read(roomsWithAGame);
  expect(rooms.length).toBeGreaterThan(0);
  for (const { state, newest } of rooms) expect(state).toContainEqual(newest);
});

async function refusalOf(client: SqlClient, id: string): Promise<unknown> {
  const refused = await client
    .run(
      sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id) VALUES (${id}, ${'x'}, ${'y'})`
    )
    .then(
      () => null,
      (error: unknown) => error
    );
  assert.ok(refused instanceof Error, 'a second row with the same id fails');
  return {
    code: 'code' in refused ? refused.code : null,
    constraint: 'constraint' in refused ? refused.constraint : null,
  };
}

test('the short way to the database refuses a row with the same names as the way over the wire', async () => {
  await using script = await openCommands();
  const { place, session, block } = await script.read(({ stage, memory }) => ({
    place: stage.place,
    session: stage.session,
    block: memory.contents.get('friends_blocks')?.values().next().value,
  }));
  const id = String(block?.['id']);
  const { client } = createPostgresCluster(
    place.database,
    scheduleOn(session)
  ).connect({
    name: 'server',
    pooled: true,
    connections: 1,
    connectionOf: (connection) => connection,
  });
  const overTheWire = await inVirtualTime(session, async () =>
    refusalOf(await client, id)
  );
  expect(overTheWire).toEqual({
    code: '23505',
    constraint: 'friends_blocks_pkey',
  });
  expect(await refusalOf(connectionTo(place.database), id)).toEqual(
    overTheWire
  );
});

test('a batched role check drops only the role refusal when another command in the same moment ends the row', async () => {
  await using script = await openCommands();
  const { ada, pending, requestId } = await script.read((world) => {
    const device = deviceNamed(world, 'ada');
    const requests = world.memory.contents.get('friends_requests');
    const row = [...(requests?.values() ?? [])].find(
      (one) =>
        one['to_user_id'] === device.member && one['status'] === 'pending'
    );
    assert.ok(row !== undefined, 'ada starts with a pending friend request');
    return {
      ada: device,
      pending: world.memory.contents,
      requestId: String(row['id']),
    };
  });
  const declined = new Map(pending);
  const requests = new Map(pending.get('friends_requests'));
  const target = requests.get(requestId);
  assert.ok(target !== undefined, 'the pending request row is present');
  requests.set(requestId, { ...target, status: 'declined' });
  declined.set('friends_requests', requests);
  const base = {
    nowMs: START_MS,
    before: pending,
    device: ada,
    command: 'acceptFriendRequest',
    args: { requestId },
    isGone: false,
    proofAgesMs: [0],
  };
  expect(decisionOn(base).refusals).toContain('FRIENDS_FORBIDDEN');
  expect(decisionOn({ ...base, after: pending }).refusals).toContain(
    'FRIENDS_FORBIDDEN'
  );
  expect(decisionOn({ ...base, after: declined }).refusals).toEqual([
    'requires_account',
    'not_granted',
    'requires_recent_proof',
  ]);
});

const LONG_AGO_SET_MS = 25_000;
const BACKOFF_MS = 3;
const TURNS_OF_WORK = 6;

test('the clock never leaps over a cleared timer while the work is still going on', async () => {
  const session = await virtualTimeRuntime({ startTime: 0 }).open('leap');
  try {
    const { timers, clock } = session.ports;
    timers.clearTimeout(timers.setTimeout(() => undefined, LONG_AGO_SET_MS));
    const endedAt = await inVirtualTime(session, async () => {
      await new Promise<void>((resolve) => {
        timers.setTimeout(resolve, BACKOFF_MS);
      });
      for (let turn = 0; turn < TURNS_OF_WORK; turn += 1)
        await waitQuiescence();
      return clock.now();
    });
    expect(endedAt).toBe(BACKOFF_MS);
  } finally {
    await session.dispose();
  }
});
