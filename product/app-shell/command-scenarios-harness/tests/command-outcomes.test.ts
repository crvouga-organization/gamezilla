import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import {
  createPostgresCluster,
  scheduleOn,
} from '@platform/storage-scenarios-harness/postgres-cluster';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import {
  connectionsTo,
  NO_TROUBLE,
} from '@product/command-contents-harness/connection';
import { contentsOf, rowsOf } from '@product/command-contents-harness/database';
import type { Answer } from '@product/command-contents-harness/phones';
import { inVirtualTime } from '@product/product-server-harness/in-virtual-time';
import {
  APPLIED,
  verdictsIn,
} from '@product/product-server-harness/product-server';
import {
  type Envelope,
  saving,
  tokenOf,
} from '@product/product-server-harness/requests';
import { decisionOn } from '@product/product-server-harness/rights';
import {
  elsewhere,
  onStage,
  type Parts,
  PRODUCTION_PARTS,
  type Setting,
  type Stage,
} from '@product/product-server-harness/stage';
import {
  START_MS,
  signIn,
  startingPoint,
} from '@product/product-server-harness/starting-point';
import { withTampering } from '@product/product-server-harness/tampered-connection';
import { isOwnNote } from '../src/housekeeping';
import type { Moment } from '../src/moments';
import { deviceNamed } from '../src/world';
import { ask, openCommands, signInAll } from './command-script';

type App = Setting & Stage;

async function withApp<T>(
  run: (app: App) => Promise<T>,
  parts: Parts = PRODUCTION_PARTS
) {
  const point = await startingPoint();
  const image = {
    database: point.image,
    rooms: point.rooms,
    files: point.files,
  };
  return elsewhere({ point, parts }, { image, startMs: START_MS }, (stage) =>
    run({ ...stage, point, parts })
  );
}

function command(
  { session }: App,
  name: string,
  args: JsonValue,
  { seq = 1001, person = 'ada' }: { seq?: number; person?: string } = {}
): Envelope {
  return {
    id: session.ports.createId(),
    name,
    args: JSON.stringify(args),
    clientId: 'app-on-' + person,
    seq,
    createdAt: new Date(session.ports.clock.now()).toISOString(),
    originTraceparent: null,
  };
}

function request(
  app: App,
  commands: readonly Envelope[],
  person = 'ada',
  proof = 0
) {
  const { id } = deviceNamed(app, person);
  return saving({ id, token: tokenOf(person, proof) }, commands);
}

function send(app: App, ...commands: Envelope[]) {
  return inVirtualTime(app.session, () =>
    app.server.service.ask(request(app, commands))
  );
}

function verdict(answer: Answer, sent: Envelope) {
  expect(answer.status).toBe(200);
  return present(verdictsIn(answer).get(sent.id), 'verdict for ' + sent.name);
}

const rename = {
  spaceId: 'space-of-ada',
  title: 'Garden room',
  extra: 'unknown field',
};

test('stopping the worker on either side of COMMIT leaves different durable state', async () => {
  await withApp(async ({ place: { database } }) => {
    const title = () =>
      rowsOf(database, 'spaces').get(rename.spaceId)?.['title'];
    const original = title();
    expect(original).not.toBe(rename.title);
    for (const afterCommit of [false, true]) {
      const { open, stopped, isStopped } = connectionsTo(database, {
        kind: 'worker stops',
        at: 3,
        afterCommit,
      });
      const saving = open().transaction((tx) =>
        tx.run(
          sql`UPDATE spaces SET title = ${rename.title} WHERE id = ${rename.spaceId}`
        )
      );
      await Promise.race([saving, stopped]);
      expect(isStopped()).toBe(true);
      expect(title()).toBe(afterCommit ? rename.title : original);
    }
  });
});

test('an odd field can be accepted, while invalid text gets a refusal with a reason', async () => {
  await withApp(async (app) => {
    const spaces = () => rowsOf(app.place.database, 'spaces');
    const before = spaces();
    const invalid = command(app, 'renameSpace', {
      ...rename,
      title: 'bad\0title',
    });
    expect(verdict(await send(app, invalid), invalid)).toMatchObject({
      status: 'rejected',
      code: 'INVALID_ARGS',
      message: expect.stringMatching(/\S/),
    });
    expect(spaces()).toEqual(before);

    const valid = command(app, 'renameSpace', rename, { seq: 1002 });
    expect(verdict(await send(app, valid), valid).status).toBe('applied');
    const after = spaces();
    expect(after.get(rename.spaceId)?.['title']).toBe(rename.title);
    expect(before.has('space-of-ben')).toBe(true);
    for (const [id, row] of before)
      if (id !== rename.spaceId) expect(after.get(id)).toEqual(row);
  });
});

test('a server failure after the odd request wrote its title rolls the entire save back', async () => {
  let updates = 0;
  const parts = withTampering(
    {
      on: 'UPDATE spaces SET updated_at = ?, title = ?',
      meanwhile: () => {
        updates += 1;
      },
    },
    {
      on: 'INSERT INTO sync_engine_observability_events',
      fails: 'interrupted after update',
    }
  );
  await withApp(async (app) => {
    const warmup = command(app, 'ensureProfile', {});
    expect(verdict(await send(app, warmup), warmup).status).toBe('applied');
    const sent = command(app, 'renameSpace', rename, { seq: 1002 });
    const saved = () =>
      contentsOf(app.place.database, app.point.contents.keys());
    const before = saved();
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const { value } = await onStage(
        { point: app.point, parts },
        { stage: app, trouble: NO_TROUBLE },
        (service) => service.ask(request(app, [sent]))
      );
      expect(value?.status).toBe(500);
      expect(updates).toBe(attempt);
      expect(saved()).toEqual(before);
    }
  });
});

async function exported(app: App, person: string) {
  const {
    session,
    place,
    server: { service },
  } = app;
  await signIn(place.database, session.ports.clock.now(), {
    person,
    session: 1,
    id: session.ports.createId(),
  });
  const sent = command(
    app,
    'requestPersonalDataExport',
    {},
    { seq: 1002, person }
  );
  const answer = await inVirtualTime(session, () =>
    service.ask(request(app, [sent], person, 1))
  );
  expect(verdict(answer, sent).status).toBe('applied');
  for (const wait of [2_000, 15_000]) {
    await session.advanceTime(wait);
    expect(await inVirtualTime(session, () => service.background())).toEqual(
      []
    );
  }
  const owner = deviceNamed(app, person).member;
  const rows = rowsOf(place.database, 'profile_account_privacy');
  const exportRow = [...rows.values()].find((r) => r['owner_id'] === owner);
  return String(present(exportRow?.['export_detail'], 'export_detail'));
}

test('a profile change affects only its owner and leaves a bystander’s complete export untouched', async () => {
  const baseline = await withApp((app) => exported(app, 'ben'));
  expect(baseline).toContain('Home of zqben');
  await withApp(async (app) => {
    const profiles = () => rowsOf(app.place.database, 'profile_details');
    const before = profiles();
    const city = 'Tucson';
    const sent = command(app, 'updateProfileDetails', { city });
    expect(verdict(await send(app, sent), sent).status).toBe('applied');
    const after = profiles();
    const owner = deviceNamed(app, 'ada').member;
    const changed = [...after.values()].filter(
      (row) => row['owner_id'] === owner
    );
    expect(changed).toMatchObject([{ city }]);
    expect(after.size).toBe(before.size);
    for (const [id, row] of before)
      if (row['owner_id'] !== owner) expect(after.get(id)).toEqual(row);
    expect(await exported(app, 'ben')).toBe(baseline);
    expect(await exported(app, 'ada')).toContain(city);
  });
});

test('the server handles a deadlocked save and reports failed background work to the caller', async () => {
  const unhandled: unknown[] = [];
  const observe = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', observe);
  try {
    await withApp(async (app) => {
      const save = command(app, 'ensureProfile', {});
      const { value, struck } = await onStage(
        app,
        { stage: app, trouble: { kind: 'statement refused', at: 1 } },
        (service) => service.ask(request(app, [save]))
      );
      expect(struck).toBe(true);
      expect(verdict(present(value, 'answer after retry'), save).status).toBe(
        'applied'
      );
    });
    const parts = withTampering({
      on: 'UPDATE outbox_deliveries SET claimed_until',
      fails: 'interrupted background work',
    });
    await withApp(async ({ session, server }) => {
      expect(
        await inVirtualTime(session, () => server.service.background())
      ).toEqual(['Error: interrupted background work']);
    }, parts);
    await waitQuiescence();
    expect(unhandled).toEqual([]);
  } finally {
    process.off('unhandledRejection', observe);
  }
});

async function overlap(app: App, commands: readonly Envelope[]) {
  const {
    session,
    place,
    server: { service },
  } = app;
  const cluster = createPostgresCluster(place.database, scheduleOn(session));
  const connect = () =>
    cluster.connect({
      name: 'server',
      pooled: true,
      connections: 1,
      connectionOf: (connection) => connection,
    }).client;
  try {
    return await inVirtualTime(session, () =>
      service.on({ ...place, connect }, () =>
        Promise.all(commands.map((sent) => service.ask(request(app, [sent]))))
      )
    );
  } finally {
    await cluster.close();
  }
}

type Order = 'accept first' | 'decline first' | 'overlap' | 'batch';

async function decideRequest(order: Order) {
  return withApp(async (app) => {
    const { database } = app.place;
    const requests = () => rowsOf(database, 'friends_requests');
    const pending = [...requests().values()].find(
      (row) =>
        row['from_user_id'] === deviceNamed(app, 'cleo').member &&
        row['to_user_id'] === deviceNamed(app, 'ada').member &&
        row['status'] === 'pending'
    );
    const requestId = String(present(pending, 'pending request to Ada')['id']);
    const commands = [
      command(app, 'acceptFriendRequest', { requestId }),
      command(app, 'declineFriendRequest', { requestId }, { seq: 1002 }),
      command(app, 'acceptFriendRequest', { requestId }, { seq: 1003 }),
      command(app, 'declineFriendRequest', { requestId }, { seq: 1004 }),
    ];
    const answers = await answerIn(app, commands, order);
    const results = new Map(
      answers.flatMap((answer) => [...verdictsIn(answer)])
    );
    expect(results.size).toBe(commands.length);
    return {
      verdicts: commands.map(({ id }) =>
        present(results.get(id), 'decision verdict')
      ),
      status: requests().get(requestId)?.['status'],
      friendships: [...rowsOf(database, 'friends_friendships').values()]
        .filter((row) => row['source_request_id'] === requestId)
        .map((row) => [row['user_low'], row['user_high'], row['deleted_at']]),
    };
  });
}

async function answerIn(app: App, commands: readonly Envelope[], order: Order) {
  if (order === 'overlap') return overlap(app, commands);
  if (order === 'batch') return [await send(app, ...commands)];
  const answers: Answer[] = [];
  for (const sent of order === 'accept first'
    ? commands
    : commands.toReversed())
    answers.push(await send(app, sent));
  return answers;
}

test('four simultaneous or batched decisions give the same verdicts and friendship as a serial order', async () => {
  const accepted = await decideRequest('accept first');
  const declined = await decideRequest('decline first');
  expect(accepted.status).toBe('accepted');
  expect(accepted.friendships).toHaveLength(1);
  expect(declined.status).toBe('declined');
  expect(declined.friendships).toHaveLength(0);
  expect(accepted.verdicts).not.toEqual(declined.verdicts);
  expect([accepted, declined]).toContainEqual(await decideRequest('overlap'));
  expect(await decideRequest('batch')).toEqual(accepted);
});

test('searching again forgets only a finished match that nobody still holds', async () => {
  await using script = await openCommands();
  const { matchId, sharedIds } = await script.read((world) => {
    const cleo = deviceNamed(world, 'cleo').member;
    const moderator = deviceNamed(world, 'moderator').member;
    const owners = world.memory.contents.get('matchmaking_owners');
    const cleoCurrent = owners?.get(cleo)?.['current_id'];
    const modCurrent = owners?.get(moderator)?.['current_id'];
    const rows = [
      ...(world.memory.contents.get('matchmaking_matched')?.values() ?? []),
    ];
    const match = rows.find((row) => row['id'] === cleoCurrent)?.['match_id'];
    assert.ok(typeof match === 'string', 'cleo starts holding a match');
    assert.ok(
      rows.find((row) => row['id'] === modCurrent)?.['match_id'] === match,
      'moderator holds the same match'
    );
    const ids = new Set(
      rows.filter((row) => row['match_id'] === match).map((row) => row['id'])
    );
    return { matchId: match, sharedIds: ids };
  });
  expect(sharedIds.size).toBe(2);
  for (const [who, stakes, timeControl] of [
    ['moderator', 'rated', '3d'],
    ['cleo', 'casual', '5+0'],
  ] as const) {
    const recipe = {
      requestId: { '#fresh': 0 },
      spaceId: { '#known space_id': 0 },
      stakes,
      timeControl,
    };
    const { verdicts } = await ask(script, who, {
      name: 'findChessOpponent',
      recipe,
    });
    expect([...verdicts.values()][0]?.status).toBe(APPLIED);
  }
  const remaining = await script.read(({ memory }) => [
    ...(memory.contents.get('matchmaking_matched')?.values() ?? []),
  ]);
  expect(remaining.filter((row) => row['match_id'] === matchId)).toEqual([]);
});

function matchCleanupMoment(
  before: Moment['before'],
  member: string,
  status: 'applied' | 'rejected',
  after: Moment['after']
): Moment {
  const device = {
    name: 'cleo',
    person: 'cleo',
    id: 'device-cleo',
    member,
    hasAccount: true,
    isStaff: false,
  };
  const delivery = { device, signIn: null, isModified: false, envelopes: [] };
  const answer = { status: 200, text: '', failures: [] };
  const verdicts = new Map([['cmd-1', { status, code: null, message: null }]]);
  return {
    kind: 'saves',
    trouble: 'none',
    struck: false,
    askedAgain: false,
    fromMs: 0,
    untilMs: 0,
    reactions: [{ delivery, answer, verdicts }],
    before,
    after,
    changes: [],
    failures: [],
    involved: new Set(),
    goneBefore: new Set(),
    goneAfter: new Set(),
    answeredBefore: new Map(),
    unlike: null,
    unheard: [],
  };
}

test('isOwnNote excuses only applied deletion of an unheld finished match', () => {
  const matchedRow = { id: 'm1', owner_id: 'cleo', match_id: 'match-1' };
  const otherRow = { id: 'm2', owner_id: 'moderator', match_id: 'match-1' };
  const before = new Map([
    [
      'matchmaking_matched',
      new Map([
        ['m1', matchedRow],
        ['m2', otherRow],
      ]),
    ],
  ]);
  const owners = (key: string, id: string) =>
    new Map([
      ['matchmaking_owners', new Map([[key, { id: key, current_id: id }]])],
    ]);
  const idleAfter = owners('cleo', 'm3');
  const heldAfter = owners('moderator', 'm2');
  const del = {
    table: 'matchmaking_matched',
    id: 'm2',
    before: otherRow,
    after: null,
  };
  const upd = { ...del, after: otherRow };
  expect(
    isOwnNote(del, matchCleanupMoment(before, 'cleo', APPLIED, idleAfter))
  ).toBe(true);
  expect(
    isOwnNote(del, matchCleanupMoment(before, 'cleo', APPLIED, heldAfter))
  ).toBe(false);
  expect(
    isOwnNote(del, matchCleanupMoment(before, 'ada', APPLIED, idleAfter))
  ).toBe(false);
  expect(
    isOwnNote(upd, matchCleanupMoment(before, 'cleo', APPLIED, idleAfter))
  ).toBe(false);
  expect(
    isOwnNote(del, matchCleanupMoment(before, 'cleo', 'rejected', idleAfter))
  ).toBe(false);
});

test('guests, free accounts and subscribers can choose a language and return to the device language', async () => {
  await using script = await openCommands();
  await signInAll(script);
  for (const device of ['cleo', 'guest', 'ben']) {
    for (const language of ['ar', 'pl', 'en', 'device']) {
      const { verdicts } = await ask(script, device, {
        name: 'updateProfileAppearance',
        recipe: { language },
      });
      expect([...verdicts.values()][0]?.status).toBe(APPLIED);
    }
  }
});

test('a language choice cannot authorize another profile change', async () => {
  await using script = await openCommands();
  const base = await script.read((world) => ({
    nowMs: START_MS,
    before: world.memory.contents,
    device: deviceNamed(world, 'guest'),
    command: 'updateProfileAppearance',
    isGone: false,
    proofAgesMs: [0],
  }));
  for (const args of [
    { language: 'ar', board: { key: 'chess:theme', value: 'ocean' } },
    { language: 'ar', showBadge: true },
    { language: 'pl', ownerId: 'ben' },
    { language: 'unknown' },
  ])
    expect(decisionOn({ ...base, args }).answer).toBe('no');
});
