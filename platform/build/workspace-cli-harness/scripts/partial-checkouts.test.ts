import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { isJsonRecord } from './checked-json';

const ROOT = join(import.meta.dir, '../../../..');
const WORKFLOWS = join(ROOT, '.github/workflows');
const SCRIPT = /\bbun ((?:platform|product|apps)\/[\w./-]+\.ts)\b/g;
const transpiler = new Bun.Transpiler({ loader: 'ts' });

type Job = {
  readonly name: string;
  readonly files: ReadonlySet<string>;
  readonly scripts: readonly string[];
};

function records(value: unknown): readonly Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isJsonRecord) : [];
}

/** `/product/` outside cone mode names the same folder as `product`. */
function pathOfPattern(pattern: string): string {
  return pattern.replaceAll(/^\/|\/$/g, '');
}

function partialFiles(step: Record<string, unknown>): readonly string[] {
  const options = step['with'];
  const files = isJsonRecord(options) ? options['sparse-checkout'] : undefined;
  return typeof files === 'string'
    ? files.split('\n').filter(Boolean).map(pathOfPattern)
    : [];
}

function scriptsOf(step: Record<string, unknown>): readonly string[] {
  const { run } = step;
  if (typeof run !== 'string') return [];
  return [...run.matchAll(SCRIPT)].flatMap(([, path]) => path ?? []);
}

function jobsOf(file: string): readonly Job[] {
  const parsed: unknown = Bun.YAML.parse(
    readFileSync(join(WORKFLOWS, file), 'utf8')
  );
  if (!isJsonRecord(parsed) || !isJsonRecord(parsed['jobs'])) return [];
  return Object.entries(parsed['jobs']).flatMap(([name, job]) => {
    const steps = isJsonRecord(job) ? records(job['steps']) : [];
    const installs = steps.some((step) => /bun install/.test(`${step['run']}`));
    const files = new Set(steps.flatMap(partialFiles));
    return files.size === 0 || installs
      ? []
      : [{ name: `${file} ${name}`, files, scripts: steps.flatMap(scriptsOf) }];
  });
}

function sourceOf(from: string, specifier: string): string {
  const path = normalize(join(dirname(from), specifier));
  return existsSync(join(ROOT, path)) ? path : `${path}.ts`;
}

const MOST_FILES = 200;

function importsOf(path: string): readonly string[] {
  if (!path.endsWith('.ts')) return [];
  const source = readFileSync(join(ROOT, path), 'utf8').replace(/^#!.*/, '');
  return transpiler
    .scanImports(source)
    .map((found) => found.path)
    .filter((specifier) => !/^(?:node:|bun(?::|$))/.test(specifier));
}

function missingFrom({ files, scripts }: Job): readonly string[] {
  const reached = [...new Set(scripts)];
  const missing: string[] = [];
  for (let index = 0; index < MOST_FILES; index++) {
    const path = reached[index];
    if (path === undefined) return missing;
    if (
      !files.has(path) &&
      ![...files].some((dir) => path.startsWith(dir + '/'))
    ) {
      missing.push(`${path} is not checked out`);
      continue;
    }
    for (const specifier of importsOf(path)) {
      const local = specifier.startsWith('.');
      if (!local)
        missing.push(`${path} imports ${specifier}, which is not installed`);
      else if (!reached.includes(sourceOf(path, specifier)))
        reached.push(sourceOf(path, specifier));
    }
  }
  throw new Error('A script in a partial checkout reaches too many files');
}

const JOBS = readdirSync(WORKFLOWS)
  .filter((file) => file.endsWith('.yml'))
  .flatMap(jobsOf)
  .filter((job) => job.scripts.length > 0);

test('the jobs with a partial checkout are found', () => {
  const names = JOBS.map((job) => job.name);
  expect(names).toContain('ops-failure-reconciliation.yml reconcile');
  expect(names).toContain('ops-security-alerts.yml monitors-security-alerts');
});

// regression: partial-checkout-imports-a-package
test.each(JOBS.map((job) => [job.name, job] as const))(
  '%s checks out everything its scripts import',
  (_name, job) => {
    expect(missingFrom(job)).toEqual([]);
  }
);
