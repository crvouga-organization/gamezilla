import { describe, expect, test } from 'bun:test';
import { answersOf, ENGINES } from '../src/contract';
import { CONTRACT_CASES } from '../src/contract-cases';
import {
  bundleContractScripts,
  withSimulatedBrowser,
} from '../src/simulated-browser';

const scripts = await bundleContractScripts();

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
