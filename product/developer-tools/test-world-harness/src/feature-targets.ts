import { digestJson } from '@pkgs/deterministic-scenario-shared-ts/digest';
import type {
  Scenario,
  ScenarioSetup,
} from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type {
  ScenarioContext,
  WorldLifecycle,
  WorldStep,
} from '@pkgs/gherkin-shared-ts/registry';
import { worldLifecycle } from '@pkgs/gherkin-shared-ts/registry';

export const EXAMPLE_SETUP: ScenarioSetup = {
  seed: 1,
  fidelity: 'in-process',
  input: null,
  decisions: { schedule: { rest: 'first', picks: [] } },
  network: null,
};

type Factory = (
  ctx: ScenarioContext,
  steps: readonly WorldStep[]
) => ScenarioTarget;
const targets = new WeakMap<WorldLifecycle<unknown>, Factory>();

export function registerFeatureTarget(
  lifecycle: WorldLifecycle<unknown>,
  create: Factory
) {
  targets.set(lifecycle, create);
}

export function exampleId(
  ctx: ScenarioContext,
  steps: readonly WorldStep[]
): string {
  const revision = digestJson({
    name: ctx.scenarioName,
    variant: ctx.variant ?? null,
    tags: ctx.tags,
    steps: steps.map(({ keyword, text, docString, dataTable }) => [
      keyword,
      text,
      docString ?? null,
      dataTable ?? null,
    ]),
  });
  return `examples/${ctx.packageName}/${ctx.featureUri}/${ctx.testId}/${revision}`;
}

export function commandName(step: WorldStep, index: number): string {
  return `${String(index + 1)}. ${step.keyword} ${step.text}`;
}

export function registeredFeatureTarget(
  {
    ctx,
    steps,
  }: { readonly ctx: ScenarioContext; readonly steps: readonly WorldStep[] },
  scenario: Scenario
): ScenarioTarget | null {
  if (
    scenario.target !== exampleId(ctx, steps) ||
    scenario.fidelity !== EXAMPLE_SETUP.fidelity ||
    scenario.seed !== EXAMPLE_SETUP.seed ||
    scenario.input !== null ||
    scenario.network !== null ||
    scenario.steps.some(({ action, args }, index) => {
      const step = steps[index];
      return (
        step === undefined ||
        action !== commandName(step, index) ||
        args.length !== 0
      );
    })
  )
    return null;
  return targets.get(worldLifecycle(ctx))?.(ctx, steps) ?? null;
}
