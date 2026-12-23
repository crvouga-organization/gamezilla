// @io-wall-ok environment
import { describe, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import type { Layer } from '@platform/conformance-shared/evidence';
import type { StepOutcome } from '@platform/gherkin-shared/failure';
import {
  formatScenarioFailure,
  undefinedStepSnippet,
} from '@platform/gherkin-shared/failure';
import { takeObservedCases } from '@platform/gherkin-shared/observed-cases';
import type { SpecScenario, SpecStep } from '@platform/gherkin-shared/parse';
import { parseFeature } from '@platform/gherkin-shared/parse';
import type {
  ScenarioContext,
  ScenarioVariant,
  StepMatch,
  WorldStep,
} from '@platform/gherkin-shared/registry';
import {
  matchStep,
  scenarioVariants,
  worldLifecycle,
} from '@platform/gherkin-shared/registry';
import { tagFilter } from '@platform/gherkin-shared/tags';
import { recordScenario } from './evidence';
import { withScenarioCleanup } from './scenario-cleanup';

export type RunFeatureOptions = {
  readonly packageName: string;
  readonly featureUri: string;
  readonly tags?: string | undefined;
  readonly skip?: readonly string[] | undefined;
  readonly slice?: Slice | undefined;
  readonly timeoutMs?: number | undefined;
  readonly reportDir?: string | undefined;
  readonly layer?: Layer | undefined;
};

type Slice = { readonly index: number; readonly count: number };

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function outcome(step: SpecStep, status: StepOutcome['status']): StepOutcome {
  return { keyword: step.keyword, text: step.text, line: step.line, status };
}

function definitionText(match: StepMatch, step: SpecStep): string {
  if (match.kind === 'match') return match.definition.location;
  if (match.kind === 'undefined') {
    return `none — undefined step. Add to tests/steps/:\n${undefinedStepSnippet(step.keyword, step.text)}`;
  }
  return `ambiguous — ${match.definitions.map((d) => `${d.text} (${d.location})`).join(' | ')}`;
}

async function runStep(
  world: unknown,
  match: StepMatch,
  step: SpecStep
): Promise<void> {
  if (match.kind === 'undefined') {
    throw new Error(`undefined step: ${step.keyword} ${step.text}`);
  }
  if (match.kind === 'ambiguous') {
    throw new Error(`ambiguous step: ${step.keyword} ${step.text}`);
  }
  const extra: unknown[] = [];
  if (step.docString !== undefined) extra.push(step.docString);
  if (step.dataTable !== undefined) extra.push(step.dataTable);
  await match.definition.body(world, ...match.args, ...extra);
}

type ScenarioRun = {
  readonly options: RunFeatureOptions;
  readonly featureName: string;
  readonly scenario: SpecScenario;
};

function scenarioContext(run: ScenarioRun): ScenarioContext {
  const { options, scenario } = run;
  return {
    packageName: options.packageName,
    featureUri: options.featureUri,
    featureName: run.featureName,
    scenarioName: scenario.name,
    scenarioLine: scenario.line,
    tags: scenario.tags,
    testId: `${slug(options.featureUri.replace(/^.*\//, '').replace(/\.feature$/, ''))}.${slug(scenario.name)}`,
  };
}

async function runWorldStep(
  context: {
    world: unknown;
    lifecycle: ReturnType<typeof worldLifecycle>;
  },
  step: WorldStep
): Promise<void> {
  const run = () => step.run(context.world);
  if (context.lifecycle.record !== undefined) {
    await context.lifecycle.record(context.world, step, run);
  } else {
    await run();
  }
}

function runName(scenario: SpecScenario, ctx: ScenarioContext): string {
  return ctx.variant === undefined
    ? scenario.name
    : `${scenario.name} [${ctx.variant.label}]`;
}

function variantContext(
  base: ScenarioContext,
  variant: ScenarioVariant
): ScenarioContext {
  return { ...base, variant, testId: `${base.testId}.${slug(variant.id)}` };
}

function boundSteps(
  scenario: SpecScenario,
  matched?: (match: StepMatch) => void
): readonly WorldStep[] {
  return scenario.steps.map((step) => ({
    ...step,
    run: (current) => {
      const match = matchStep(step.text);
      matched?.(match);
      return runStep(current, match, step);
    },
  }));
}

export function featureExamples(source: string, options: RunFeatureOptions) {
  const feature = parseFeature(source, options.featureUri);
  return feature.scenarios.flatMap((scenario) =>
    scenarioRuns({ options, featureName: feature.name, scenario }).flatMap(
      ({ ctx }) =>
        ctx instanceof Error ? [] : [{ ctx, steps: boundSteps(scenario) }]
    )
  );
}

async function runScenario(
  run: ScenarioRun,
  ctx: ScenarioContext
): Promise<string[]> {
  const { options, scenario } = run;
  const lifecycle = worldLifecycle(ctx);
  let match: StepMatch | undefined;
  const steps = boundSteps(scenario, (found) => {
    match = found;
  });
  const world = await lifecycle.create(ctx, steps);
  takeObservedCases(world);
  const outcomes: StepOutcome[] = [];
  return withScenarioCleanup(
    async () => {
      for (const [index, step] of steps.entries()) {
        match = undefined;
        const callsBefore = lifecycle.calls?.(world).length ?? 0;
        try {
          await runWorldStep({ world, lifecycle }, step);
          outcomes.push(outcome(step, 'passed'));
        } catch (cause) {
          await lifecycle.failed?.(world, cause).catch((error: unknown) => {
            console.warn(
              `${options.featureUri}:${String(step.line)} ${runName(scenario, ctx)}: capturing failure evidence failed: ${String(error)}`
            );
          });
          const failing = outcome(step, 'failed');
          const rest = scenario.steps
            .slice(index + 1)
            .map((s) => outcome(s, 'skipped'));
          throw new Error(
            formatScenarioFailure({
              packageName: options.packageName,
              featureUri: options.featureUri,
              featureName: run.featureName,
              scenarioName: runName(scenario, ctx),
              scenarioLine: scenario.line,
              steps: [...outcomes, failing, ...rest],
              failingStep: failing,
              definition:
                match === undefined
                  ? 'step could not be matched'
                  : definitionText(match, step),
              calls: (lifecycle.calls?.(world) ?? []).slice(callsBefore),
              cause,
            }),
            { cause }
          );
        }
      }
      return takeObservedCases(world);
    },
    () => lifecycle.dispose(world)
  );
}

async function scenarioTest(
  run: ScenarioRun,
  ctx: ScenarioContext,
  source: string
): Promise<void> {
  const { options } = run;
  let cases: string[] = [];
  const record = (status: 'pass' | 'fail', detail?: string) => {
    if (options.reportDir === undefined) return;
    recordScenario({
      reportDir: options.reportDir,
      packageName: options.packageName,
      featureUri: options.featureUri,
      featureSource: source,
      layer: options.layer ?? 'system',
      scenarioName: run.scenario.name,
      cases,
      variant: ctx.variant?.id,
      status,
      detail,
    });
  };
  try {
    cases = await runScenario(run, ctx);
  } catch (cause) {
    record('fail', failureDetail(cause));
    throw cause;
  }
  record('pass');
}

const MAX_AGGREGATE_DEPTH = 32;

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function failureDetail(error: unknown): string {
  let current = error;
  for (let depth = 0; depth < MAX_AGGREGATE_DEPTH; depth++) {
    if (!(current instanceof AggregateError && current.cause !== undefined))
      break;
    current = current.cause;
  }
  const inner =
    current instanceof Error && current.cause !== undefined
      ? current.cause
      : current;
  const text = messageOf(inner);
  return text.split('\n')[0] ?? text;
}

export function runFeature(
  source: string,
  options: RunFeatureOptions,
  register: (
    name: string,
    run: () => Promise<void>,
    timeout?: number
  ) => void = test
): void {
  const feature = parseFeature(source, options.featureUri);
  const selected = tagFilter(options.tags ?? process.env['SPEC_TAGS']);
  const skipped = new Set(options.skip ?? []);
  const slice = options.slice ?? { index: 0, count: 1 };
  assert.positiveInteger(
    slice.count,
    'feature slice count must be a positive integer'
  );
  assert.nonNegativeInteger(
    slice.index,
    'feature slice index must be a non-negative integer'
  );
  describe(feature.name, () => {
    assert.positiveInteger(
      slice.count,
      'feature slice count must be a positive integer'
    );
    for (const [ordinal, scenario] of feature.scenarios.entries()) {
      if (ordinal % slice.count !== slice.index) continue;
      if (!selected(scenario.tags) || skipped.has(scenario.name)) continue;
      const run = { options, featureName: feature.name, scenario };
      for (const { name, ctx } of scenarioRuns(run))
        register(
          name,
          () =>
            ctx instanceof Error
              ? Promise.reject(ctx)
              : scenarioTest(run, ctx, source),
          options.timeoutMs
        );
    }
  });
}

function scenarioRuns(
  run: ScenarioRun
): readonly { name: string; ctx: ScenarioContext | Error }[] {
  const base = scenarioContext(run);
  const variants = scenarioVariants(base);
  if (variants === null) return [{ name: run.scenario.name, ctx: base }];
  if (variants.length === 0)
    return [
      {
        name: run.scenario.name,
        ctx: new Error(
          `${run.options.featureUri}:${String(run.scenario.line)} ${run.scenario.name}: no variant the host registers offers what this scenario shows`
        ),
      },
    ];
  return variants.map((variant) => {
    const ctx = variantContext(base, variant);
    return { name: runName(run.scenario, ctx), ctx };
  });
}
