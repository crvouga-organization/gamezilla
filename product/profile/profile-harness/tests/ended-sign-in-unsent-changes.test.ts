import { expect, test } from 'bun:test';
import { accountIdOf } from '@product/test-world-harness/identity';
import '@product/test-world-harness/platform';
import { ageUsername } from '@product/profile-harness/age-username';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import '@product/profile-harness/profile.steps';
import { matchStep } from '@platform/gherkin-shared/registry';
import sql from '@platform/sql-shared/sql';
import { readUsernameSaveFace } from '@product/profile-harness/profile-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { restoreActorConnection } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { openHarness } from './open-profile-harness';
import './steps/sessions.steps';

async function follow(s: OpenHarness, steps: readonly string[]) {
  const memo = new Map<string, unknown>();
  const world = { s, memo, ctx: {} };
  for (const step of steps) {
    const [kind = '', ...words] = step.split(' ');
    const found = matchStep(words.join(' '));
    if (found.kind !== 'match') throw new Error(`${found.kind}: ${step}`);
    memo.set('scenario-step-kind', kind);
    await found.definition.body(world, ...found.args);
  }
}

const RENAMED_OFFLINE = [
  'Given Alice is signed in with Google',
  "Given Alice's username is @alice_one",
  'Given Alice is also signed in on another device',
  'Given Alice is offline',
  'Given Alice has renamed themselves to @alice_two',
];

const RENAMED_OFFLINE_THEN_SIGNED_OUT_ELSEWHERE = [
  ...RENAMED_OFFLINE,
  'Given Alice has signed out everywhere on their other device',
  'When the connection comes back',
  'Then Alice is told changes they had not shared were not kept within 150 seconds',
];

function holdersOf(s: OpenHarness, username: string) {
  return s.read((h) =>
    h.harness.serverSql.sqlClient.query(
      sql<{ id: string }>`SELECT id FROM profile WHERE username = ${username}`
    )
  );
}

test('a rename accepted without an answer survives local removal after sign-out elsewhere', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await follow(s, RENAMED_OFFLINE);
  const account = await s.read(accountIdOf, 'alice');
  const net = await s.read((w) => w.harness.net);
  const mutations = '/api/mutations';
  const held = net.holdHttp('alice', mutations);
  let accepted = false;
  held.acceptWithoutAnswer(() => {
    accepted = true;
  });
  try {
    await s.apply(restoreActorConnection, 'alice');
    await s.until(() => accepted, { maxMs: 5_000 });
    expect(await holdersOf(s, 'alice_two')).toEqual([{ id: account }]);
    await follow(s, ['Given Alice has signed out everywhere on their other device']);
    const ui = await s.read(actorUi, 'alice');
    const notice = ui.get(Handles.signedOutNotice);
    await notice.expect.visible({ timeoutMs: 150_000 });
    expect(await notice.attribute('data-unshared')).toBe('removed-locally');
    expect(await notice.text()).toMatch(/changes already sent may have reached your account/i);
    expect(await notice.text()).not.toMatch(/were lost|won.t restore/i);
  } finally {
    net.releaseHttp('alice', mutations);
  }
  await follow(s, ['When Alice signs in with Google']);
  expect(await s.read(accountIdOf, 'alice')).toBe(account);
  expect(await holdersOf(s, 'alice_two')).toEqual([{ id: account }]);
}, 85_000);

// regression: unsent-change-lands-on-guest
test('a rename that was not kept is given to nobody, not to the new guest', async () => {
  await using s = await openHarness();
  await follow(s, RENAMED_OFFLINE_THEN_SIGNED_OUT_ELSEWHERE);
  await s.advanceTime(10_000);
  expect(await holdersOf(s, 'alice_two')).toEqual([]);
}, 85_000);

test('a rename that was not kept is not sent by the next sign-in and stays free to take', async () => {
  await using s = await openHarness();
  await follow(s, RENAMED_OFFLINE_THEN_SIGNED_OUT_ELSEWHERE);
  await follow(s, ['When Alice signs in with Google']);
  await s.advanceTime(10_000);
  expect(await holdersOf(s, 'alice_two')).toEqual([]);
  const account = await s.read(accountIdOf, 'alice');
  expect(await holdersOf(s, 'alice_one')).toEqual([{ id: account ?? '' }]);
  await s.apply(ageUsername, 'alice');
  await follow(s, ['When Alice tries to use username "alice_two"']);
  await s.advanceTime(5_000);
  expect(await s.read(readUsernameSaveFace, 'alice')).toBe('Saved');
}, 85_000);

// regression: signed-out-change-sent-on-next-sign-in
test('a rename still unsent when the person signs out here is not sent by their next sign-in', async () => {
  await using s = await openHarness();
  await follow(s, [
    'Given Alice is signed in with Google',
    "Given Alice's username is @alice_one",
    'Given Alice is offline',
    'Given Alice has renamed themselves to @alice_two',
    'Given Alice has signed out',
    'When the connection comes back',
  ]);
  await s.advanceTime(10_000);
  await follow(s, ['When Alice signs in with Google']);
  await s.advanceTime(10_000);
  expect(await holdersOf(s, 'alice_two')).toEqual([]);
  const account = await s.read(accountIdOf, 'alice');
  expect(await holdersOf(s, 'alice_one')).toEqual([{ id: account ?? '' }]);
}, 85_000);
