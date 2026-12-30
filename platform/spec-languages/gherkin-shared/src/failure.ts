import type { SpecStep } from './parse';

const HOST_LIMIT = Symbol.for('gherkin.host-limit');

export function hostLimit(reason: string): Error {
  return Object.assign(new Error(`host limit: ${reason}`), {
    [HOST_LIMIT]: true,
  });
}

export function isHostLimit(error: unknown): boolean {
  return typeof error === 'object' && error !== null && HOST_LIMIT in error;
}

export type StepOutcome = Omit<SpecStep, 'type' | 'docString' | 'dataTable'> & {
  readonly status: 'passed' | 'failed' | 'skipped';
};

export type ScenarioFailure = {
  readonly packageName: string;
  readonly featureUri: string;
  readonly featureName: string;
  readonly scenarioName: string;
  readonly scenarioLine: number;
  readonly steps: readonly StepOutcome[];
  readonly failingStep: StepOutcome;
  readonly definition: string;
  readonly calls: readonly string[];
  readonly cause: unknown;
};

function causeText(cause: unknown): string {
  if (cause instanceof Error) {
    const lines = cause.message.split('\n');
    const stackHead = (cause.stack ?? '')
      .split('\n')
      .filter((line) => line.trim().startsWith('at '))
      .slice(0, 4);
    return [...lines, ...stackHead].join('\n    ');
  }
  return String(cause);
}

const STATUS_MARK: Record<StepOutcome['status'], string> = {
  passed: '✓',
  failed: '✗',
  skipped: '-',
};

export function formatScenarioFailure(f: ScenarioFailure): string {
  const calls =
    f.calls.length === 0
      ? '    (no world calls recorded)'
      : f.calls.map((call) => `    ${call}`).join('\n');
  const steps = f.steps
    .map(
      (step) =>
        `    ${STATUS_MARK[step.status]} ${step.keyword} ${step.text}  (line ${String(step.line)})`
    )
    .join('\n');
  return [
    `scenario failed: ${f.scenarioName}`,
    `  package:   ${f.packageName}`,
    `  feature:   ${f.featureUri}:${String(f.scenarioLine)}  ${f.featureName}`,
    `  step:      ${f.failingStep.keyword} ${f.failingStep.text}  (${f.featureUri}:${String(f.failingStep.line)})`,
    `  definition: ${f.definition}`,
    '  world calls during the step:',
    calls,
    `  cause: ${causeText(f.cause)}`,
    '  steps:',
    steps,
  ].join('\n');
}

export function undefinedStepSnippet(keyword: string, text: string): string {
  const kind = /^(given|when|then)$/i.test(keyword)
    ? keyword[0]?.toUpperCase() + keyword.slice(1).toLowerCase()
    : 'Step';
  const escaped = text.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `${kind}('${escaped}', async (w) => {\n  // one harness call, then assert (Then)\n});`;
}

const observations = new WeakMap<object, Set<string>>();

export function observeCase(world: object, id: string): void {
  const cases = observations.get(world) ?? new Set<string>();
  cases.add(id);
  observations.set(world, cases);
}

export function takeObservedCases(world: unknown): string[] {
  if (typeof world !== 'object' || world === null) return [];
  const cases = observations.get(world);
  observations.delete(world);
  return [...(cases ?? [])];
}
