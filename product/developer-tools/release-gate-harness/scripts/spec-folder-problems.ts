// @io-wall-ok filesystem
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contextSpecPaths } from '@platform/conformance-server/spec-locations';
import {
  claimsSpecFile,
  contextSpecAt,
} from '@platform/conformance-shared/spec-paths';
import { REPO_ROOT } from './spec-constants';
import { GLOSSARY_FILE } from './spec-glossary';
import { contextEntryProblem, specsRootEntryProblem } from './spec-kinds';

type SpecRunner = {
  readonly name: string;
  readonly specDomains: readonly string[];
  readonly specFiles: readonly string[] | undefined;
};

export function claimedPaths(
  paths: readonly string[],
  specFiles: readonly string[] | undefined
): readonly string[] {
  return paths.filter((path) =>
    claimsSpecFile(specFiles, contextSpecAt(path)?.file ?? path)
  );
}

export function contextEntryProblems(folder: string): string[] {
  const inner = readdirSync(join(REPO_ROOT, folder), {
    withFileTypes: true,
  });
  return inner.flatMap((entry) => {
    const problem = contextEntryProblem(
      folder,
      entry.name,
      entry.isDirectory()
    );
    return problem === null ? [] : [problem];
  });
}

export function ownerProblems(
  path: string,
  field: string,
  owners: readonly string[]
): string[] {
  return owners.length > 1
    ? [`${path}/: run by several packages' ${field} (${owners.join(', ')})`]
    : [];
}

export function fileOwnerProblems(
  context: string,
  packages: readonly SpecRunner[]
): string[] {
  const runners = packages.filter((pkg) => pkg.specDomains.includes(context));
  if (runners.length === 0) return [];
  return contextSpecPaths(REPO_ROOT, context)
    .filter((path) => !path.endsWith(`/${GLOSSARY_FILE}`))
    .flatMap((path) => {
      const owners = runners
        .filter((pkg) => claimedPaths([path], pkg.specFiles).length > 0)
        .map((pkg) => pkg.name);
      if (owners.length === 1) return [];
      return owners.length === 0
        ? [`${path}: no package's specFiles claims it, so it would never run`]
        : [
            `${path}: run by several packages' specDomains (${owners.join(', ')}) — split the context with specFiles`,
          ];
    });
}

export function specsRootProblems(): string[] {
  const root = join(REPO_ROOT, 'specs');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const problem = specsRootEntryProblem(entry.name, entry.isDirectory());
    return problem === null ? [] : [problem];
  });
}
