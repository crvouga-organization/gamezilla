import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { answersOf, ENGINES } from '../src/contract';
import { CONTRACT_CASES } from '../src/contract-cases';
import {
  bundleContractScripts,
  withSimulatedBrowser,
} from '../src/simulated-browser';

const scripts = await bundleContractScripts();

test('Firefox Back reports a complete restore or a fresh page after leaving', async () => {
  const back = present(
    CONTRACT_CASES.find(
      ({ id }) => id === 'lifecycle/going-back-loads-or-restores'
    ),
    'Back navigation contract'
  );
  const engine = 'firefox';
  const restored = await withSimulatedBrowser({ engine, scripts }, back.play);
  const reloaded = await withSimulatedBrowser(
    { engine, scripts, otherwise: { keepsPages: false } },
    back.play
  );
  expect(restored).toBe('shown,shown,leave may return,hidden,visible,restored');
  expect(reloaded).toBe('shown,shown,leave,hidden,shown');
  expect(answersOf(back, engine)).toEqual([restored, reloaded]);
});

describe.each([...ENGINES])('the simulated %s', (engine) => {
  const cases = CONTRACT_CASES.filter(
    ({ cannot }) => cannot?.[engine] === undefined
  );
  test.each(cases.map((contract) => [contract.id, contract] as const))(
    '%s',
    async (_, contract) => {
      const seen = await withSimulatedBrowser(
        { engine, scripts },
        contract.play
      );
      expect(answersOf(contract, engine)).toContainEqual(seen);
    }
  );
});
