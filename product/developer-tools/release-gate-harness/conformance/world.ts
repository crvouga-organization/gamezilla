// @io-wall-ok filesystem

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  contextSpecPaths,
  productSpecFile,
  specFolders,
} from '@platform/conformance-server/spec-locations';
import type {
  ClosureWorld,
  DecisionFacts,
  ObjectiveFacts,
} from '@platform/conformance-shared/closure';
import type { ConformanceManifest } from '@platform/conformance-shared/manifest';
import { parseManifest } from '@platform/conformance-shared/manifest';
import type {
  SpecFile,
  SpecFileKind,
} from '@platform/conformance-shared/proofs';
import {
  claimsSpecFile,
  contextSpecAt,
} from '@platform/conformance-shared/spec-paths';
import { parseDmn } from '@platform/dmn-shared/model';
import { isSyntheticFeatureSource } from '@platform/gherkin-shared/tags';
import { isLiveObjectiveSource } from '@platform/openslo-shared/live';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import {
  asRecord,
  asString,
  asStringMap,
  optionalField,
} from '@platform/workspace-cli-harness/json-checks';
import type { JsonRecord } from '@platform/workspace-cli-harness/json-fields';
import { MAIN_VERIFY_TASKS } from '@platform/workspace-cli-harness/turbo-ci-run';
import { readTurboTasks } from '@platform/workspace-cli-harness/turbo-config';
import { REPO_ROOT } from '../scripts/spec-constants';
import type { SpecPackage } from '../scripts/spec-packages';
import { specPackages } from '../scripts/spec-packages';
import { campaignBindings } from './campaigns';
import { EVIDENCE_MAP } from './evidence-map';
import type { PackageScripts, TurboTasks } from './gating-tasks';
import { reachableVerifyTasks } from './gating-tasks';

export const MANIFEST_PATH = productSpecFile(REPO_ROOT, 'conformance.yaml');
const LIVE_TASK = 'health';
const CAPABILITY_INPUT = { id: 'capability', name: 'what they want to do' };

const KINDS: readonly (readonly [SpecFileKind, string, string])[] = [
  ['behavior', '.feature', 'spec domains'],
  ['dynamics', '.qnt', 'Quint models'],
  ['decisions', '.dmn', 'decision tables'],
  ['structure', '.als', 'structures'],
  ['objectives', '.openslo.yaml', 'objective files'],
];

function kindOf(name: string): (typeof KINDS)[number] | null {
  if (name === 'events.qnt') return null;
  return KINDS.find(([, suffix]) => name.endsWith(suffix)) ?? null;
}

const read = (path: string): string =>
  readFileSync(join(REPO_ROOT, path), 'utf8');

export function specDirectories(): readonly string[] {
  return specFolders(REPO_ROOT).map(({ context }) => context);
}

function runsLive(
  pkg: SpecPackage,
  input: {
    readonly context: string;
    readonly liveTask: boolean;
    readonly synthetic: boolean;
    readonly liveObjective: boolean;
  }
): boolean {
  if (!input.liveTask || pkg.liveDomains.length === 0) return false;
  const matches =
    pkg.liveDomains.includes(input.context) ||
    input.synthetic ||
    input.liveObjective;
  return matches && scriptsOf(pkg.dir).includes(LIVE_TASK);
}

function scriptsOf(dir: string): readonly string[] {
  return Object.keys(scriptsField(manifestAt(dir), dir));
}

function manifestAt(dir: string): JsonRecord {
  return asRecord(
    JSON.parse(read(`${dir}/package.json`)),
    `${dir}/package.json`
  );
}

function scriptsField(
  manifest: JsonRecord,
  what: string
): Readonly<Record<string, string>> {
  return optionalField(manifest, 'scripts', asStringMap, what) ?? {};
}

function unbound(pkg: SpecPackage, path: string, noun: string): boolean {
  return pkg.problems.some(
    (problem) =>
      problem.startsWith(`${path}:`) ||
      problem.startsWith(`${pkg.dir}: runs ${noun}`)
  );
}

const LIVE_KINDS: readonly SpecFileKind[] = ['behavior', 'objectives'];

function liveFlags(path: string, kindName: SpecFileKind) {
  const text = LIVE_KINDS.includes(kindName) ? read(path) : '';
  return {
    synthetic: kindName === 'behavior' && isSyntheticFeatureSource(text),
    liveObjective: kindName === 'objectives' && isLiveObjectiveSource(text),
  };
}

function specFile(input: {
  readonly context: string;
  readonly path: string;
  readonly packages: readonly SpecPackage[];
  readonly liveTask: boolean;
}): SpecFile | null {
  const { path } = input;
  const name = contextSpecAt(path)?.file ?? path;
  const kind = kindOf(name);
  if (kind === null) return null;
  const [kindName, , noun] = kind;
  const { synthetic, liveObjective } = liveFlags(path, kindName);
  const harness =
    synthetic || liveObjective
      ? []
      : input.packages.filter(
          (pkg) =>
            pkg.specDomains.includes(input.context) &&
            claimsSpecFile(pkg.specFiles, name)
        );
  const live = LIVE_KINDS.includes(kindName)
    ? input.packages.filter((pkg) =>
        runsLive(pkg, {
          context: input.context,
          liveTask: input.liveTask,
          synthetic,
          liveObjective,
        })
      )
    : [];
  const runners = [...harness, ...live];
  return {
    path,
    context: input.context,
    kind: kindName,
    harness: harness.length > 0,
    live: live.length > 0,
    bound:
      runners.length > 0 &&
      runners.every(
        (pkg) =>
          !unbound(pkg, path, noun) &&
          (kindName !== 'behavior' || pkg.stepsEntry !== null)
      ),
  };
}

export function specFiles(
  packages: readonly SpecPackage[],
  tasks: TurboTasks
): readonly SpecFile[] {
  const liveTask = Object.hasOwn(tasks, LIVE_TASK);
  const campaigns = campaignBindings(
    reachableVerifyTasks(tasks, packageScripts(), MAIN_VERIFY_TASKS)
  );
  return [
    ...campaigns.specs,
    ...specDirectories()
      .filter((context) => !campaigns.domains.has(context))
      .flatMap((context) =>
        contextSpecPaths(REPO_ROOT, context).flatMap(
          (path) => specFile({ context, path, packages, liveTask }) ?? []
        )
      ),
  ];
}

function decisionFacts(
  specs: readonly SpecFile[],
  problems: string[]
): DecisionFacts[] {
  const out: DecisionFacts[] = [];
  for (const spec of specs.filter((s) => s.kind === 'decisions')) {
    const parsed = parseDmn(read(spec.path));
    if (!parsed.ok) {
      problems.push(
        `${spec.path}: does not read as a decision table — ${parsed.issues.join('; ')}`
      );
      continue;
    }
    for (const decision of parsed.definitions.decisions.filter((decision) =>
      decision.outputs.some(
        (output) =>
          output.name === 'answer' &&
          output.values?.includes('yes') &&
          output.values.includes('no')
      )
    )) {
      const input = decision.inputs.find(
        (i) => i.id === CAPABILITY_INPUT.id || i.name === CAPABILITY_INPUT.name
      );
      out.push({
        specUri: spec.path,
        id: decision.id,
        capabilities:
          input === undefined
            ? null
            : input.domain.kind === 'values'
              ? input.domain.values.map(String)
              : [],
      });
    }
  }
  return out;
}

function objectiveFacts(
  specs: readonly SpecFile[],
  problems: string[]
): ObjectiveFacts[] {
  const out: ObjectiveFacts[] = [];
  for (const spec of specs.filter((s) => s.kind === 'objectives')) {
    const parsed = parseOpenSlo(read(spec.path));
    if (!parsed.ok) {
      problems.push(
        `${spec.path}: is not a well-formed objective — ${parsed.issues.join('; ')}`
      );
      continue;
    }
    for (const slo of parsed.doc.slos) {
      out.push({ specUri: spec.path, slo: slo.name, service: slo.service });
    }
  }
  return out;
}

export function turboTasks(): TurboTasks {
  return readTurboTasks();
}

export function packageScripts(): PackageScripts {
  const out = new Map<string, ReadonlySet<string>>();
  for (const tier of ['apps', 'libs', 'pkgs']) {
    for (const entry of readdirSync(join(REPO_ROOT, tier), {
      withFileTypes: true,
    })) {
      const dir = `${tier}/${entry.name}`;
      if (
        !entry.isDirectory() ||
        !existsSync(join(REPO_ROOT, dir, 'package.json'))
      )
        continue;
      const manifest = manifestAt(dir);
      out.set(
        optionalField(manifest, 'name', asString, dir) ?? dir,
        new Set(Object.keys(scriptsField(manifest, dir)))
      );
    }
  }
  return out;
}

export type ConformanceWorld = {
  readonly world: ClosureWorld | null;
  readonly manifest: ConformanceManifest | null;
  readonly packages: readonly SpecPackage[];
  readonly specs: readonly SpecFile[];
  readonly problems: readonly string[];
};

export function readConformanceWorld(): ConformanceWorld {
  const problems: string[] = [];
  const parsed = parseManifest(read(MANIFEST_PATH));
  if (!parsed.ok)
    problems.push(
      ...parsed.issues.map((issue) => `${MANIFEST_PATH}: ${issue}`)
    );
  const packages = specPackages();
  const tasks = turboTasks();
  const gatingTasks = reachableVerifyTasks(
    tasks,
    packageScripts(),
    MAIN_VERIFY_TASKS
  );
  const campaigns = campaignBindings(gatingTasks);
  problems.push(...campaigns.problems);
  const specs = specFiles(packages, tasks);
  const decisions = decisionFacts(specs, problems);
  const objectives = objectiveFacts(specs, problems);
  const manifest = parsed.ok ? parsed.manifest : null;
  const world: ClosureWorld | null =
    manifest === null
      ? null
      : {
          manifest,
          specDirectories: specDirectories().filter(
            (domain) => !campaigns.domains.has(domain)
          ),
          specs,
          decisions,
          objectives,
          evidence: EVIDENCE_MAP,
          gatingTasks,
        };
  return { world, manifest, packages, specs, problems };
}
