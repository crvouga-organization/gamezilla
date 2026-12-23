import { expect } from 'bun:test';
import { NETWORK_INPUTS } from '@libs/light-cycles-harness-ts/light-cycles-network-inputs';
import { LIGHT_CYCLES_NETWORK_TARGET } from '@libs/light-cycles-harness-ts/light-cycles-network-system';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type {
  Scenario,
  ScenarioStep,
} from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { ScenarioError } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import fc from 'fast-check';

export const lightCyclesStep: fc.Arbitrary<ScenarioStep> = fc.oneof(
  ...Object.entries(NETWORK_INPUTS).map(([action, input]) => ({
    weight: input.weight,
    arbitrary: input.args.map((args) => ({ action, args })),
  }))
);

export function lightCyclesRecording(
  seed: number,
  steps: readonly ScenarioStep[]
): Scenario {
  return {
    target: LIGHT_CYCLES_NETWORK_TARGET.id,
    fidelity: 'in-process',
    seed,
    input: null,
    network: null,
    decisions: null,
    steps: [...steps, { action: 'settleArena', args: [] }],
  };
}

export async function verifyLightCyclesRecording(recording: Scenario) {
  const result = await replayScenario(
    LIGHT_CYCLES_NETWORK_TARGET,
    recording,
    null
  );
  if (result.failure !== null) throw new ScenarioError(result);
  expect(result.commands.applied).toBe(recording.steps.length);
  expect(result.checks).toEqual({
    'authoritative-arena': recording.steps.length,
    'absent-riders': recording.steps.length,
    'devices-stay-valid': recording.steps.length,
    'devices-converge': 1,
  });
  return result;
}
