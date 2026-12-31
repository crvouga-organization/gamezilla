#!/usr/bin/env bun

// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readEvidence,
  readVariantRequirements,
} from '@platform/conformance-server/evidence-store';
import {
  productSpecFile,
  specTreeFiles,
} from '@platform/conformance-server/spec-locations';
import { closureProblems } from '@platform/conformance-shared/closure';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { sha256 } from '@platform/conformance-shared/evidence';
import type { VariantRequirements } from '@platform/conformance-shared/variants';
import { specVariants } from '@platform/conformance-shared/variants';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import { hostRuntime } from '@platform/os-server/host';
import { modelTemporalProperties } from '@platform/quint-server/temporal';
import { requiredRoutes } from '@product/test-world-harness/product-journey';
import type { ReportInput, ReportSpec } from '../conformance/evaluate';
import { evaluateLines, evaluateVariantCells } from '../conformance/evaluate';
import { EVIDENCE_MAP, RELEASE_GATE_TASKS } from '../conformance/evidence-map';
import { gateVerdicts } from '../conformance/gate-verdicts';
import { requiredEvidence } from '../conformance/required-evidence';
import { variantSummary } from '../conformance/variant-evidence';
import type { ConformanceReport } from '../conformance/verdict';
import {
  decideVerdict,
  renderVerdict,
  specRevision,
} from '../conformance/verdict';
import { readConformanceWorld } from '../conformance/world';
import { reportBuckets } from './conformance-report-buckets';
import { REPO_ROOT } from './spec-constants';

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

const REPORT_PATH = '.cache/conformance/report.json';

function git(args: readonly string[]): string {
  const result = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '';
}

function specTreeHashes(): readonly { path: string; sha256: string }[] {
  return specTreeFiles(REPO_ROOT).map((path) => ({
    path,
    sha256: sha256(readFileSync(join(REPO_ROOT, path), 'utf8')),
  }));
}

const { world, manifest, packages, specs, problems } = readConformanceWorld();
const closure = [
  ...problems,
  ...(world === null ? [] : closureProblems(world)),
];
const scenarios = new Map(
  packages.flatMap((pkg) =>
    pkg.features.map(
      (feature) => [feature.uri, feature.scenarios.map((s) => s.name)] as const
    )
  )
);
const policies = parseOpenSlo(
  readFileSync(
    join(
      REPO_ROOT,
      'product/infrastructure/infra-observability-server/slo-alert-policies.openslo.yaml'
    ),
    'utf8'
  )
);
if (!policies.ok) throw new Error(policies.issues.join('\n'));
const reportSpecs: ReportSpec[] = specs.map((spec) => {
  const source = readFileSync(join(REPO_ROOT, spec.path), 'utf8');
  return {
    ...spec,
    required: requiredEvidence(spec, source, policies.doc.alertPolicies),
    sha256: sha256(source),
    accessibility: EVIDENCE_MAP.accessibility.includes(spec.path),
    scenarios: scenarios.get(spec.path) ?? [],
    temporalProperties:
      spec.kind === 'dynamics' ? modelTemporalProperties(source) : [],
  };
});

const records: EvidenceRecord[] = [];
const malformed: string[] = [];
const declared: VariantRequirements[] = [];
for (const bucket of reportBuckets(REPO_ROOT)) {
  const read = readEvidence(bucket);
  records.push(...read.records);
  malformed.push(...read.malformed);
  const variants = readVariantRequirements(bucket);
  declared.push(...variants.requirements);
  malformed.push(...variants.malformed);
}

const decisionSpec = new Map(
  (world?.decisions ?? []).map((d) => [d.id, d.specUri])
);
const input: ReportInput = {
  specs: reportSpecs,
  routes: requiredRoutes(
    readFileSync(
      join(REPO_ROOT, productSpecFile(REPO_ROOT, 'product.machine.json')),
      'utf8'
    ),
    readFileSync(
      join(REPO_ROOT, productSpecFile(REPO_ROOT, 'journeys.yaml')),
      'utf8'
    )
  ),
  records,
  malformed,
  variants: specVariants(declared),
  closure,
  capabilities: (manifest?.product.capabilities ?? []).map((capability) => ({
    id: capability.id,
    decision: capability['decided by'],
    specUri:
      decisionSpec.get(capability['decided by']) ?? '(no decision table)',
  })),
  gateTasks: RELEASE_GATE_TASKS,
  gates: await gateVerdicts(RELEASE_GATE_TASKS),
};

const edition = git(['rev-parse', 'HEAD']);
const verdict = decideVerdict({
  edition,
  lines: evaluateLines(input),
  require: manifest?.['production readiness'].require ?? null,
  readiness: EVIDENCE_MAP['production readiness'],
});
const cells = evaluateVariantCells(input);
const current = new Map(reportSpecs.map((spec) => [spec.path, spec.sha256]));
const report: ConformanceReport = {
  ...verdict,
  specRevision: specRevision(specTreeHashes(), sha256),
  artifact: {
    commit: edition,
    dirty: git(['status', '--porcelain']) !== '',
  },
  environment: {
    secretsEnv: process.env['SECRETS_ENV']?.trim() || null,
    platform: hostRuntime.platform,
    arch: hostRuntime.arch,
    bun: Bun.version,
  },
  evidence: records.map((record) => ({
    ...record,
    fresh: current.get(record.specUri) === record.specSha256,
  })),
  variants: cells,
};
mkdirSync(join(REPO_ROOT, '.cache/conformance'), { recursive: true });
writeFileSync(
  join(REPO_ROOT, REPORT_PATH),
  `${JSON.stringify(report, null, 2)}\n`
);

printLine(renderVerdict(verdict));
if (cells.length > 0)
  printLine(`\nper-variant evidence: ${variantSummary(cells)}`);
printLine(
  `\nspec revision ${report.specRevision.slice(0, 12)} · commit ${report.artifact.commit.slice(0, 12)}${report.artifact.dirty ? ' (dirty)' : ''} · ${String(records.length)} evidence records · ${REPORT_PATH}`
);
process.exit(verdict.productionReadiness === 'pass' ? 0 : 1);
