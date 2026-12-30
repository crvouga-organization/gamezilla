import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { SUBSCRIPTION_TARGET as target } from '../src/subscription-target';

function step(action: string, arg: JsonValue) {
  return { action, args: [arg] };
}

async function play(...steps: ScenarioStep[]) {
  const result = await target.play(
    exampleSetup('subscription faults'),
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

const checkout = step('startCheckout', 'ann');

test('subscription sweeps replay the actual payment calls and SQL statements', async () => {
  const base = await play(checkout);
  for (const [only, phase] of [
    ['callTrouble', 'before-ack'],
    ['serverStops', 'after-commit'],
  ] as const) {
    const sites = base.timeline[0]?.sites?.[only] ?? [];
    expect(sites.length).toBeGreaterThan(1);
    const result = await exploreFaults({
      target,
      base,
      only,
      maxReplays: sites.length,
      expired: () => false,
      limits: null,
      observe: ({ checks }) => {
        expect(checks['subscription.access-follows-payment']).toBe(1);
        expect(checks['subscription.everyone-can-subscribe-again']).toBe(1);
      },
    });
    expect(result.fired).toBe(sites.length);
    expect(result.unconfirmed).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.failures.map(({ failure }) => failure?.message)).toEqual([]);
    const fired = sites.filter((site) => site.phase === phase).length;
    expect(fired).toBeGreaterThan(0);
    expect(result.byPhase).toMatchObject([
      { action: only, phase, fired, recovered: fired },
    ]);
  }
}, 60_000);

test('after the last checkout commit the page is lost, then retrying and paying grants access once', async () => {
  const base = await play(checkout);
  const { args } = present(
    base.timeline[0]?.sites?.['serverStops']?.findLast(
      (site) => site.phase === 'after-commit'
    ),
    'checkout committed'
  );
  const stop = { action: 'serverStops', args };
  const interrupted = await play(stop, checkout);
  expect(interrupted.features).toContain('fired:serverStops@after-commit');
  expect(interrupted.observed).toMatchObject({ unpaidPages: 0, withAccess: 0 });
  const retry = await play(
    stop,
    checkout,
    checkout,
    step('payCheckout', 'ann'),
    step('confirmCheckoutReturn', 'ann')
  );
  expect(retry.observed).toMatchObject({
    subscriptions: 'trialing',
    kept: 'trialing',
    withAccess: 1,
    unpaidPages: 0,
  });
});

test('a provider outage blocks injection into its calls and no-op toggles never fire', async () => {
  const outage = step('providerUnreachable', {
    provider: 'stripe',
    down: true,
  });
  const held = step('noticesHeld', true);
  const result = await play(
    held,
    held,
    outage,
    outage,
    step('callTrouble', { kind: 'refused', at: 1 }),
    checkout,
    step('teamSwitchesProvider', 'stripe-second')
  );
  const steps = result.timeline.map(({ sites }) => sites);
  expect(steps[0]?.['providerUnreachable']).toContainEqual({
    args: outage.args,
    placement: 'initial',
  });
  expect(steps[0]?.['noticesHeld']).toContainEqual({
    args: held.args,
    fired: true,
  });
  expect(steps[1]?.['noticesHeld']).toEqual([
    { args: [false], placement: 'after' },
  ]);
  expect(steps[2]?.['providerUnreachable']).toContainEqual({
    args: outage.args,
    fired: true,
  });
  expect(steps[3]?.['providerUnreachable']).toEqual([
    { args: [{ provider: 'stripe', down: false }], placement: 'after' },
  ]);
  expect(steps[4]?.['callTrouble']).toEqual([]);
  expect(steps[5]?.['callTrouble']).toEqual([]);
  expect(steps[6]?.['providerUnreachable']).toContainEqual({
    args: [{ provider: 'stripe-second', down: true }],
    placement: 'after',
  });
});

test('only handled notices can repeat, and a busy duplicate delivery is skipped', async () => {
  const result = await play(
    checkout,
    step('payCheckout', 'ann'),
    step('noticeArrives', 0),
    step('together', [step('noticeRepeats', 0), step('noticeRepeats', 1)])
  );
  const repeats = result.timeline.map(({ sites }) => sites?.['noticeRepeats']);
  expect(repeats[1]).toEqual([]);
  expect(repeats[2]).toEqual([{ args: [], picks: 1, placement: 'after' }]);
  expect(repeats[3]?.filter((site) => site.fired)).toEqual([
    { args: [0], fired: true, placement: 'after' },
  ]);
});

test('an armed fault only fires at consumption, with the original arguments', async () => {
  for (const fault of [
    step('callTrouble', { kind: 'answer-is-lost', at: 2 }),
    step('serverStops', 2),
  ]) {
    const result = await play(fault, checkout);
    expect(result.timeline[0]?.sites?.[fault.action]).toEqual([]);
    expect(
      result.timeline[1]?.sites?.[fault.action]?.filter((site) => site.fired)
    ).toEqual([
      {
        args: fault.args,
        fired: true,
        placement: 'before',
        ...(fault.action === 'callTrouble' && { phase: 'before-ack' }),
      },
    ]);
  }
});
