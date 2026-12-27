import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { AUTH_FAULTS } from '@platform/sign-in-harness/sign-in-events';
import {
  signInSetup,
  SIGN_IN_TARGET as target,
} from '@platform/sign-in-harness/system';
import type { JsonValue } from '@platform/test-runtime-shared/json';

function step(action: string, arg: JsonValue): ScenarioStep {
  return { action, args: [arg] };
}

const APPLE_EMAIL = 'alice@icloud.com';
function signIn(provider: 'apple' | 'google', consent = 'allow') {
  const email = provider === 'apple' ? APPLE_EMAIL : 'alice@gmail.com';
  return step('signIn', {
    clientId: 'c0',
    provider,
    answers: { email, consent, emailChoice: 'hide' },
  });
}

async function play(...steps: ScenarioStep[]) {
  const result = await target.play(
    signInSetup('sign-in faults', 2),
    async (session) => {
      for (const command of steps) await session.perform(command);
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.applied).toBe(steps.length);
  const names = target.actions
    .filter(({ fault }) => fault)
    .map(({ name }) => name)
    .sort();
  for (const { sites } of result.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual(names);
  return result;
}

test('each offered request, SQL stop and provider response fires during the sign-in it targets', async () => {
  for (const provider of ['google', 'apple'] as const) {
    const base = await play(signIn(provider));
    const sites = base.timeline[0]?.sites;
    const expected = Object.keys(AUTH_FAULTS).filter(
      (name) => name.startsWith(provider) && name !== 'google.no-refresh-token'
    );
    expect(
      sites?.['setProviderFault']?.map(({ args }) => args[0]).sort()
    ).toEqual(expected.sort());
    expect(
      sites?.['requestTrouble']?.map(({ args }) => args[0])
    ).toContainEqual({ device: 'c0', kind: 'answer-is-lost', at: 2 });
    for (const only of ['setProviderFault', 'requestTrouble', 'serverStops']) {
      const count = sites?.[only]?.length ?? 0;
      expect(count).toBeGreaterThan(1);
      const result = await exploreFaults({
        target,
        base,
        only,
        maxReplays: count,
        expired: () => false,
        limits: null,
      });
      expect(result.fired).toBe(count);
      expect(result.unconfirmed).toBe(0);
      expect(result.skipped).toBe(0);
      expect(result.failures.map(({ failure }) => failure?.message)).toEqual(
        []
      );
    }
  }
}, 60_000);

test('the wrong device, an unreached provider endpoint and a user denial cannot confirm an injection', async () => {
  const result = await play(
    step('setProviderFault', 'google.userinfo-500'),
    step('setProviderFault', 'google.token-500'),
    step('requestTrouble', { device: 'c1', kind: 'never-arrives', at: 1 }),
    signIn('google'),
    step('setProviderFault', 'apple.deny'),
    signIn('apple', 'deny'),
    step('serverStops', 10000),
    signIn('apple')
  );
  const fired = [];
  for (const { sites, step } of result.timeline) {
    for (const [action, records] of Object.entries(sites ?? {})) {
      for (const { args } of records.filter((site) => site.fired))
        fired.push({ step, action, args });
    }
  }
  expect(fired).toEqual([
    { step: 3, action: 'setProviderFault', args: ['google.token-500'] },
    { step: 7, action: 'setProviderFault', args: ['apple.deny'] },
  ]);
  expect(
    result.timeline[3]?.sites?.['setProviderFault']?.map(({ args }) => args[0])
  ).not.toContain('google.userinfo-500');
}, 30_000);

test('connection, mail, clock and restart sites are gated by the current device state', async () => {
  const offline = step('setOnline', { clientId: 'c1', online: false });
  const clock = step('wrongClock', { device: 'c1', aheadMs: -1_200_000 });
  const restart = step('appRestarts', 'c1');
  const mail = step('mailWorks', false);
  const result = await play(
    offline,
    offline,
    mail,
    mail,
    signIn('google'),
    clock,
    clock,
    restart,
    step('appRestarts', 'missing')
  );
  const sites = result.timeline.map((entry) => entry.sites);
  expect(sites[0]?.['appRestarts']).toEqual([]);
  expect(sites[0]?.['wrongClock']).toEqual([]);
  expect(sites[0]?.['setOnline']).toContainEqual({
    args: offline.args,
    placement: 'initial',
  });
  expect(sites[0]?.['setOnline']).toContainEqual({
    args: offline.args,
    fired: true,
  });
  expect(sites[1]?.['setOnline']?.some(({ fired }) => fired)).toBeFalse();
  expect(sites[2]?.['mailWorks']).toContainEqual({
    args: mail.args,
    fired: true,
  });
  expect(sites[3]?.['mailWorks']).toEqual([
    { args: [true], placement: 'after' },
  ]);
  expect(sites[4]?.['wrongClock']).toContainEqual({
    args: clock.args,
    placement: 'after',
  });
  expect(sites[4]?.['appleHoldsNotices']).toEqual([]);
  expect(sites[5]?.['wrongClock']).toContainEqual({
    args: clock.args,
    fired: true,
  });
  expect(sites[6]?.['wrongClock']?.some(({ fired }) => fired)).toBeFalse();
  expect(sites[7]?.['appRestarts']).toContainEqual({
    args: restart.args,
    fired: true,
  });
  expect(sites[8]?.['appRestarts']?.some(({ fired }) => fired)).toBeFalse();
}, 30_000);

test('Apple notice choices follow actual held and sent notices', async () => {
  const hold = step('appleHoldsNotices', true);
  const result = await play(
    signIn('apple'),
    hold,
    hold,
    step('appleRelayForwarding', { email: APPLE_EMAIL, forwarding: false }),
    step('appleDeliversLate', 0),
    step('appleRepeats', 0)
  );
  const sites = result.timeline.map((entry) => entry.sites);
  expect(sites[0]?.['appleHoldsNotices']).toEqual([
    { args: [true], placement: 'after' },
  ]);
  expect(sites[1]?.['appleHoldsNotices']).toContainEqual({
    args: hold.args,
    fired: true,
  });
  expect(sites[2]?.['appleHoldsNotices']).toEqual([
    { args: [false], placement: 'after' },
  ]);
  expect(sites[3]?.['appleRepeats']).toEqual([]);
  const first = [{ args: [], picks: 1, placement: 'after' }] as const;
  expect(sites[3]?.['appleDeliversLate']).toEqual(first);
  expect(sites[4]?.['appleDeliversLate']).toEqual([{ args: [0], fired: true }]);
  expect(sites[4]?.['appleRepeats']).toEqual(first);
  expect(sites[5]?.['appleRepeats']).toContainEqual({ args: [0], fired: true });
}, 30_000);
