import type { Evaluation, Measurement } from './evaluate';
import { evaluateObjective } from './evaluate';
import type { OpenSloDoc, Slo } from './model';
import { parseOpenSlo } from './parse';
import type { MeasureContext, ObjectivesBinding } from './registry';
import { windowBounds } from './window';

export type ObjectiveResult = {
  readonly id: string;
  readonly slo: string;
  readonly objective: string;
  readonly evaluation: Evaluation;
};

export function objectiveId(slo: string, displayName: string): string {
  return `objective:${slo}:${displayName}`;
}

export function bindingIssues(
  doc: OpenSloDoc,
  binding: ObjectivesBinding
): readonly string[] {
  const issues: string[] = [];
  const file = `tests/openslo/${binding.spec}.binding.ts`;
  const used = [...new Set(doc.slos.map((slo) => slo.indicator))];
  for (const sli of used) {
    if (binding.measure[sli] === undefined) {
      issues.push(
        `SLI ${sli} has no measure — add measure['${sli}'] to ${file}`
      );
    }
  }
  const declared = new Set(doc.slis.map((sli) => sli.name));
  for (const name of Object.keys(binding.measure).sort()) {
    if (!declared.has(name)) {
      issues.push(`${file} measures ${name}, which names no SLI in the file`);
    }
  }
  return issues;
}

export async function measureSlo(input: {
  readonly doc: OpenSloDoc;
  readonly slo: Slo;
  readonly binding: ObjectivesBinding;
}): Promise<readonly ObjectiveResult[]> {
  const { doc, slo, binding } = input;
  const sli = doc.slis.find((candidate) => candidate.name === slo.indicator);
  const measure = binding.measure[slo.indicator];
  if (sli === undefined || measure === undefined) {
    return failAll(
      slo,
      `SLI ${slo.indicator} has no measure — add measure['${slo.indicator}'] to tests/openslo/${binding.spec}.binding.ts`
    );
  }
  const clock = binding.nowMs?.() ?? null;
  let measurement: Measurement;
  try {
    measurement = await measure(measureContext(slo, clock));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return failAll(slo, `the measure for SLI ${sli.name} failed: ${message}`);
  }
  const nowMs = clock ?? latestAt(measurement);
  if (nowMs === null) {
    return measurement.kind === 'totals'
      ? failAll(
          slo,
          `the measure for SLI ${sli.name} returned totals, which need the binding's nowMs to know which window they cover`
        )
      : failAll(
          slo,
          `no evidence: the measure for SLI ${sli.name} returned nothing`,
          true
        );
  }
  return slo.objectives.map((objective) => ({
    id: objectiveId(slo.name, objective.displayName),
    slo: slo.name,
    objective: objective.displayName,
    evaluation: evaluateObjective({ slo, sli, objective, measurement, nowMs }),
  }));
}

export async function checkObjectiveSpec(input: {
  readonly text: string;
  readonly binding: ObjectivesBinding;
}): Promise<{
  readonly issues: readonly string[];
  readonly results: readonly ObjectiveResult[];
}> {
  const parsed = parseOpenSlo(input.text);
  if (!parsed.ok) return { issues: parsed.issues, results: [] };
  const results: ObjectiveResult[] = [];
  for (const slo of parsed.doc.slos) {
    results.push(
      ...(await measureSlo({ doc: parsed.doc, slo, binding: input.binding }))
    );
  }
  return { issues: bindingIssues(parsed.doc, input.binding), results };
}

function measureContext(slo: Slo, clock: number | null): MeasureContext {
  if (clock === null) {
    return {
      nowMs: Number.POSITIVE_INFINITY,
      startMs: Number.NEGATIVE_INFINITY,
      endMs: Number.POSITIVE_INFINITY,
    };
  }
  return { nowMs: clock, ...windowBounds(slo, clock) };
}

function latestAt(measurement: Measurement): number | null {
  if (measurement.kind === 'totals') return null;
  const times =
    measurement.kind === 'events'
      ? measurement.events.map((e) => e.atMs)
      : measurement.samples.map((s) => s.atMs);
  let latest: number | null = null;
  for (const t of times) {
    if (Number.isFinite(t) && (latest === null || t > latest)) latest = t;
  }
  return latest;
}

function failAll(
  slo: Slo,
  detail: string,
  noEvidence = false
): readonly ObjectiveResult[] {
  return slo.objectives.map((objective) => ({
    id: objectiveId(slo.name, objective.displayName),
    slo: slo.name,
    objective: objective.displayName,
    evaluation: {
      met: false,
      observed: null,
      target: objective.target,
      considered: 0,
      detail,
      ...(noEvidence ? { noEvidence: true as const } : {}),
    },
  }));
}

export type SloStubInput = {
  readonly packageName: string;
  readonly specPath: string;
  readonly specUri: string;
  readonly entry: string;
  readonly bridge: string;
  readonly reportDir: string;
  readonly environment?: string;
};

export function sloStubFileName(specKey: string): string {
  return `${specKey
    .replace(/\.openslo\.ya?ml$/, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')}.openslo.test.ts`;
}

export function sloStubSource(input: SloStubInput): string {
  const q = JSON.stringify;
  return [
    `import ${q(input.entry)};`,
    `import { runObjectiveSpec } from ${q(input.bridge)};`,
    '',
    `runObjectiveSpec({ packageName: ${q(input.packageName)}, specPath: ${q(input.specPath)}, specUri: ${q(input.specUri)}, reportDir: ${q(input.reportDir)}${input.environment === undefined ? '' : `, environment: ${q(input.environment)}`} });`,
    '',
  ].join('\n');
}
