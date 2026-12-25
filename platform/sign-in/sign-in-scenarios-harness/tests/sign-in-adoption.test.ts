import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { SIGN_IN_TARGET } from '@platform/sign-in-harness/system';
import type { JsonValue } from '@platform/test-runtime-shared/json';

const UMA = 'uma@unverified.test';

const at = (provider: string, clientId: string) => ({
  clientId,
  provider,
  answers: { email: UMA, consent: 'allow', emailChoice: 'share' },
});

const step = (action: string, args: JsonValue): ScenarioStep => ({
  action,
  args: [args],
});

async function expectAgreement(
  steps: readonly ScenarioStep[],
  seeds: readonly number[]
): Promise<void> {
  for (const seed of seeds) {
    const { failure, commands } = await replayScenario(
      SIGN_IN_TARGET,
      {
        target: SIGN_IN_TARGET.id,
        fidelity: 'in-process',
        seed,
        input: { fabric: 'emulates-sqlite', devices: 2, cast: [] },
        network: null,
        steps,
        decisions: null,
      },
      null
    );
    expect({ seed, failure, applied: commands.applied }).toEqual({
      seed,
      failure: null,
      applied: steps.length,
    });
  }
}

test('a question that a lost confirmation leaves open is still answered by the link asked for it', async () => {
  await expectAgreement(
    [
      step('signIn', at('google', 'c1')),
      step('requestEmailLink', { clientId: 'c0', email: UMA }),
      step('openEmailLinkNumber', { clientId: 'c0', number: 1 }),
      step('requestEmailLinkAsProof', { clientId: 'c0', email: UMA }),
      step('requestTrouble', { device: 'c0', kind: 'never-arrives', at: 1 }),
      step('confirmPendingLink', at('google', 'c0')),
      step('openEmailLinkNumber', { clientId: 'c1', number: 2 }),
    ],
    [1]
  );
});

test('a device that asked for a ticket while its sign-in ended may hold one or not', async () => {
  await expectAgreement(
    [
      step('signIn', at('apple', 'c0')),
      step('stealBearer', { from: 'c0', to: 'c1' }),
      step('together', [
        { action: 'prepareLink', args: ['c1'] },
        { action: 'signOutEverywhere', args: ['c0'] },
      ]),
      step('linkProvider', at('apple', 'c1')),
    ],
    [1, 2, 3, 4, 5, 6]
  );
});
