import { isSpecPath } from '@platform/conformance-shared/spec-paths';
import { workspace } from './workspace-tools';

const UNSTRUCTURED_EXTENSION =
  /\.(?:md|mdx|markdown|rst|adoc|asciidoc|txt|mdc|org)$/i;

const FORBIDDEN_DIRS: readonly RegExp[] = [
  /^\.agents\//,
  /^\.claude\//,
  /^\.cursor\//,
  /^\.codex\/(?:skills|prompts|rules|instructions)(?:\/|$)/,
  /^\.continue\/(?:rules|prompts)(?:\/|$)/,
  /^\.kiro\/steering\//,
  /^\.clinerules(?:\/|$)/,
  /^\.windsurf\/(?:rules|workflows)\//,
  /^\.gemini\/(?:commands|instructions)(?:\/|$)/,
  /^\.github\/(?:prompts|instructions)\//,
  /^\.factory\/(?:commands|skills|rules)(?:\/|$)/,
  /^\.roo\/(?:commands|rules)(?:\/|$)/,
  /^\.opencode\/(?:commands|rules|agents)(?:\/|$)/,
  /^\.serena\/memories(?:\/|$)/,
  /^(?:apps|libs|pkgs|product|platform)\/(?:[^/]+\/)+docs\//,
  /^skills-lock\.json$/,
  /(?:^|\/)(?:\.cursorrules|\.windsurfrules|\.clinerules|\.aider\.conf\.yml|AGENTS|CLAUDE|GEMINI|COPILOT)$/,
];

const ALLOWED_DOCS_ASSET =
  /^docs\/competitive-intelligence\/images\/[^/]+\.(?:webp|mp4)$/;

const GENERATED_DOC =
  /^docs\/competitive-intelligence\/(?:(?:rivals|games)\/)?[A-Z0-9_]+\.md$/;

export const ALLOWED_MARKDOWN_BYTES: Readonly<Record<string, number>> = {
  'AGENTS.md': 2560,
  'docs/AGENT.md': 9216,
  'docs/DELIVERY.md': 9216,
  'docs/OPTIMISTIC_CI_CD.md': 8192,
  'docs/OPEN_APP_UPDATES.md': 3584,
  'docs/ROOT_CLEANUP_PLAN.md': 3072,
  '.agents/skills/workspace-change/SKILL.md': 1536,
  '.agents/skills/workspace-review/SKILL.md': 1536,
  'README.md': 512,
  'CONTRIBUTING.md': 1536,
  'SECURITY.md': 2048,
  'THIRD_PARTY_NOTICES.md': 4096,
  'docs/BDD.md': 12288,
  'docs/BROWSER.md': 8192,
  'docs/LANGUAGES.md': 3072,
  'docs/COST_AND_SYNC.md': 6144,
  'docs/COST_ROADMAP_PROGRESS.md': 16384,
  'docs/POSTGRES_MONTHLY_PARTITIONING.md': 16384,
  'docs/MONETIZATION_STRATEGY.md': 11264,
  'docs/GAME_FILES.md': 3584,
  'docs/CLIENT_WORKERS.md': 24576,
  'docs/CLIENT_WORKER_EVIDENCE.md': 9216,
  'docs/EXPLORATORY_AND_REGRESSION_TESTING.md': 16384,
  'docs/FAIR_PLAY.md': 16384,
  'docs/MAKING_BUGS_FINDABLE.md': 8192,
  'docs/MATCH_TAMPERING_THREATS.md': 20480,
  'docs/ROOM_INTERFACE_AND_MODES.md': 20480,
  'docs/audits/bdd/rubric.md': 8192,
  'docs/audits/bdd/inventory.md': 96256,
  'docs/audits/bdd/findings.md': 59392,
  'docs/audits/bdd/vocabulary.md': 10240,
  'docs/audits/bdd/remediation-plan.md': 14336,
  'docs/audits/bdd/enforcement.md': 9216,
  'docs/audits/bdd/summary.md': 9216,
  'docs/audits/bdd/LEDGER.md': 12288,
  'docs/audits/bdd/REPAIRS.md': 16384,
  'docs/audits/bdd/RUN.md': 6144,
  'docs/audits/bdd/SERVER_REVIEW.md': 4096,
};

const AUDIT_DATA = new Set([
  'docs/audits/architecture/contracts.json',
  'docs/audits/billing-monetization-coverage.json',
  'docs/audits/player-parity.json',
  'docs/audits/production-readiness.json',
  'docs/audits/bdd/verify.ts',
  'docs/audits/bdd/verify-io.ts',
  'docs/audits/bdd/verify-repairs.ts',
  'docs/audits/bdd/comparison-results.tsv',
  'docs/audits/bdd/route-results.tsv',
  'docs/audits/bdd/server-gaps.tsv',
  'docs/audits/bdd/test-run.tsv',
  'docs/audits/bdd/release-run.tsv',
  ...[
    'adapter-checks.tsv',
    'assessment.tsv',
    'checks.tsv',
    'clauses.tsv',
    'collisions.tsv',
    'contrasts.tsv',
    'decision-cases.tsv',
    'decision-layers.tsv',
    'decision-rules.tsv',
    'documentation.tsv',
    'duplicates.tsv',
    'empty-source.tsv',
    'evidence-map.tsv',
    'evidence-reducer.tsv',
    'exceptions.tsv',
    'feature-findings.tsv',
    'files.tsv',
    'helpers.tsv',
    'host-conditions.tsv',
    'host-limits.tsv',
    'manifest.sha256',
    'measures.tsv',
    'model-journeys.tsv',
    'model-links.tsv',
    'model-replay.tsv',
    'model-states.tsv',
    'model-transitions.tsv',
    'narratives.tsv',
    'objectives.tsv',
    'observations.tsv',
    'outcomes.tsv',
    'partition-validation.tsv',
    'paths.tsv',
    'provenance.tsv',
    'repeated-checks.tsv',
    'requirements.tsv',
    'rule-coverage.tsv',
    'rules.tsv',
    'runner.tsv',
    'runs.tsv',
    'scenarios.tsv',
    'shards.tsv',
    'step-warning.tsv',
    'steps.tsv',
    'structures.tsv',
    'techniques.tsv',
    'terms.tsv',
    'units.tsv',
    'unread-values.tsv',
    'variants.tsv',
    'wording.tsv',
  ].map((name) => 'docs/audits/bdd/evidence/' + name),
]);

const ALLOWED_TEXT_FILES: ReadonlySet<string> = new Set([
  'product/games/sokoban/sokoban-shared/src/catalog/boxoban-levels-license.txt',
  'platform/ui/ui-client/src/social-sign-in-button/license.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/client.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/server.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/shared.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/solid.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/test.txt',
]);

type ConfigSpec = {
  readonly parse: (text: string) => unknown;
  readonly keys: readonly string[];
};

const HARNESS_CONFIG_SPECS: Readonly<Record<string, ConfigSpec>> = {
  '.codex/config.toml': {
    parse: (text) => Bun.TOML.parse(text),
    keys: [
      'developer_instructions',
      'model_instructions_file',
      'project_doc_fallback_filenames',
      'experimental_instructions_file',
    ],
  },
  '.serena/project.yml': {
    parse: (text) => Bun.YAML.parse(text),
    keys: ['initial_prompt'],
  },
  'opencode.json': {
    parse: (text) => JSON.parse(text),
    keys: ['instructions'],
  },
  '.gemini/settings.json': {
    parse: (text) => JSON.parse(text),
    keys: ['contextFileName', 'context'],
  },
};

export const HARNESS_CONFIG_PATHS: readonly string[] =
  Object.keys(HARNESS_CONFIG_SPECS);

const DANGLING_DOC_SKIP_PATHS: readonly RegExp[] = [/\.test\.[cm]?[jt]sx?$/];

const DANGLING_DOC_EXACT_SKIP: ReadonlySet<string> = new Set([
  'platform/build/workspace-cli-harness/scripts/spec-ownership.ts',
]);

const DANGLING_DOC_PATTERNS: readonly RegExp[] = [
  /\b(?:(?:apps|libs|pkgs)|(?:product|platform)\/[^/ ]+|product\/games\/[^/ ]+)\/[^/"'` )]+\/(?:README\.md|docs\/[^/"'` )]+\.md)\b/g,
  /\bdocs\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.md\b/g,
  /\bspecs\/README\.md\b/g,
  /\bformal\/README\.md\b/g,
  /\bREADME\.md#[a-z0-9-]+/g,
  /\b(?:AGENTS|CLAUDE|GEMINI)\.md\b/g,
  /\bSee README\.md\b/g,
];

export function forbiddenPath(path: string): boolean {
  if (Object.hasOwn(ALLOWED_MARKDOWN_BYTES, path) || GENERATED_DOC.test(path))
    return false;
  if (FORBIDDEN_DIRS.some((pattern) => pattern.test(path))) return true;
  if (path.startsWith('docs/'))
    return !ALLOWED_DOCS_ASSET.test(path) && !AUDIT_DATA.has(path);
  if (!UNSTRUCTURED_EXTENSION.test(path)) return false;
  return !ALLOWED_TEXT_FILES.has(path);
}

export function byteBudgetErrors(
  sizes: ReadonlyMap<string, number>
): readonly string[] {
  const errors: string[] = [];
  for (const [path, maxBytes] of Object.entries(ALLOWED_MARKDOWN_BYTES)) {
    const actual = sizes.get(path);
    if (actual !== undefined && actual > maxBytes) {
      errors.push(
        `unstructured text exceeds budget: ${path} is ${String(actual)} bytes (max ${String(maxBytes)})`
      );
    }
  }
  return errors;
}

function skillsObject(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function skillsLockErrors(text: string): readonly string[] {
  if (text === '') return [];
  const parsed = skillsObject(text);
  if (typeof parsed !== 'object' || parsed === null)
    return ['skills-lock.json is not a JSON object'];
  if (!('skills' in parsed)) return ['skills-lock.json has no skills object'];
  const skills = parsed.skills;
  if (typeof skills !== 'object' || skills === null || Array.isArray(skills))
    return ['skills-lock.json skills must be an object'];
  const count = Object.keys(skills).length;
  if (count === 0) return [];
  return [`skills-lock.json lists ${String(count)} skills`];
}

export function unstructuredTextPathErrors(
  paths: readonly string[]
): readonly string[] {
  return paths
    .filter(forbiddenPath)
    .map((path) => `unstructured text is forbidden: ${path}`);
}

function hasNonEmptyInstructionValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

function parseHarnessConfigFields(
  path: string,
  text: string,
  parse: (raw: string) => unknown
): {
  readonly fields?: ReadonlyMap<string, unknown>;
  readonly error?: string;
} {
  try {
    const parsed = parse(text);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { error: `harness config ${path} must parse to an object` };
    }
    return { fields: new Map(Object.entries(parsed)) };
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { error: `harness config ${path} is invalid: ${detail}` };
  }
}

function harnessConfigErrors(
  path: string,
  text: string,
  spec: ConfigSpec
): readonly string[] {
  const parsed = parseHarnessConfigFields(path, text, spec.parse);
  if (parsed.error !== undefined) return [parsed.error];
  const fields = parsed.fields;
  if (fields === undefined) return [];
  return spec.keys
    .filter((key) => hasNonEmptyInstructionValue(fields.get(key)))
    .map(
      (key) =>
        `harness config ${path} must not set inline instruction field "${key}"`
    );
}

export function inlineInstructionErrors(
  configs: ReadonlyMap<string, string>
): readonly string[] {
  const errors: string[] = [];
  for (const [path, text] of configs) {
    const spec = HARNESS_CONFIG_SPECS[path];
    if (spec !== undefined) {
      errors.push(...harnessConfigErrors(path, text, spec));
    }
  }
  return errors;
}

function shouldSkipDanglingDocFile(path: string): boolean {
  return (
    path.startsWith(workspace.knownBugsDir + '/') ||
    DANGLING_DOC_EXACT_SKIP.has(path) ||
    isSpecPath(path) ||
    DANGLING_DOC_SKIP_PATHS.some((pattern) => pattern.test(path))
  );
}

function lineDanglingDocRefs(line: string): readonly string[] {
  const seen: string[] = [];
  for (const pattern of DANGLING_DOC_PATTERNS) {
    for (const match of line.matchAll(pattern)) {
      const found = match[0];
      if (
        found === 'docs/STEPS_CATALOG.md' ||
        GENERATED_DOC.test(found) ||
        Object.hasOwn(ALLOWED_MARKDOWN_BYTES, found)
      )
        continue;
      if (seen.some((earlier) => earlier.includes(found))) continue;
      seen.push(found);
    }
  }
  return seen;
}

function fileDanglingDocErrors(file: {
  readonly path: string;
  readonly text: string;
}): readonly string[] {
  const errors: string[] = [];
  for (const [index, line] of file.text.split('\n').entries()) {
    for (const ref of lineDanglingDocRefs(line)) {
      errors.push(
        `${file.path}:${String(index + 1)}: dangling reference to removed doc "${ref}"`
      );
    }
  }
  return errors;
}

export function danglingDocReferenceErrors(
  files: ReadonlyArray<{ readonly path: string; readonly text: string }>
): readonly string[] {
  return files.flatMap((file) =>
    shouldSkipDanglingDocFile(file.path) ? [] : fileDanglingDocErrors(file)
  );
}

export function agentTextErrors(
  paths: readonly string[],
  skillsLock: string,
  sizes: ReadonlyMap<string, number> = new Map(),
  configs: ReadonlyMap<string, string> = new Map()
): readonly string[] {
  return [
    ...skillsLockErrors(skillsLock),
    ...unstructuredTextPathErrors(paths),
    ...byteBudgetErrors(sizes),
    ...inlineInstructionErrors(configs),
  ];
}
