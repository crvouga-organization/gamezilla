// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { contextSpecPaths } from '@platform/conformance-server/spec-locations';
import { claimsSpecFile } from '@platform/conformance-shared/spec-paths';
import { isSyntheticFeatureSource } from '@platform/gherkin-shared/tags';
import { isLiveObjectiveSource } from '@platform/openslo-shared/parse';
import { SPEC_GLOBS } from './spec-verify-kinds';

export type SpecManifest = {
  specDomains?: string[] | undefined;
  specFiles?: string[] | undefined;
  specParts?: number | undefined;
  stackSerial?: boolean | undefined;
};

function stringListOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') return undefined;
    strings.push(entry);
  }
  return strings;
}

function manifestOf(text: string): SpecManifest {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) return {};
  return {
    specDomains: stringListOf(
      'specDomains' in parsed ? parsed.specDomains : undefined
    ),
    specFiles: stringListOf(
      'specFiles' in parsed ? parsed.specFiles : undefined
    ),
    specParts:
      'specParts' in parsed && typeof parsed.specParts === 'number'
        ? parsed.specParts
        : undefined,
    stackSerial:
      'stackSerial' in parsed && typeof parsed.stackSerial === 'boolean'
        ? parsed.stackSerial
        : undefined,
  };
}

export function specWorkers(
  env: NodeJS.ProcessEnv,
  manifest: SpecManifest,
  parallelism: number
): number {
  return env['HARNESS_MODE']?.trim() === 'stack' &&
    manifest.stackSerial === true
    ? 1
    : parallelism;
}

export function packageSpecManifest(packageDir: string): SpecManifest {
  if (!existsSync(join(packageDir, 'package.json'))) return {};
  return manifestOf(readFileSync(join(packageDir, 'package.json'), 'utf8'));
}

export function packageSpecDomains(packageDir: string): readonly string[] {
  return packageSpecManifest(packageDir).specDomains ?? [];
}

export function packageSpecs(packageDir: string, root: string): string[] {
  const { specDomains = [], specFiles } = packageSpecManifest(packageDir);
  return specDomains.flatMap((domain) =>
    contextSpecPaths(root, domain)
      .filter((path) => {
        const file = basename(path);
        return (
          file !== 'events.qnt' &&
          SPEC_GLOBS.some((glob) => new Bun.Glob(glob).match(file)) &&
          claimsSpecFile(specFiles, file)
        );
      })
      .map((path) => join(root, path))
      .filter(keepsSpec)
  );
}

export function quintBindingPaths(packageDir: string): string[] {
  const bindings = join(packageDir, 'tests/quint');
  const files = new Bun.Glob('**/*.binding.ts').scanSync(bindings);
  return [...files].sort().map((file) => join(bindings, file));
}

export function readSpecSource(path: string): string {
  return readFileSync(path, 'utf8');
}

function keepsSpec(path: string): boolean {
  if (path.endsWith('.feature'))
    return !isSyntheticFeatureSource(readSpecSource(path));
  if (path.endsWith('.openslo.yaml'))
    return !isLiveObjectiveSource(readSpecSource(path));
  return true;
}
