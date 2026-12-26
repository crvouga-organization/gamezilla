// @io-wall-ok filesystem process environment

import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { argumentBatches } from './argument-batches';
import type { WorkspacePackage } from './biome-scope';
import {
  scopedBiomeConfig,
  workspaceDeps,
  writeBiomeScope,
} from './biome-scope';
import { REPO_ROOT, readChecked } from './lint-package-inputs';
import {
  isBiomeFile,
  isPackageManifest,
  isSolidScope,
} from './lint-package-shapes';
import { tcProject } from './tc-scope';
import { repositoryWorkspace } from './workspace-model';

function run(tool: string, args: readonly string[]): Promise<boolean> {
  return new Promise((resolveRun) => {
    const child = spawn(tool, args, {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
    child.on('error', () => resolveRun(false));
    child.on('close', (code) => resolveRun(code === 0));
  });
}

export function solidTargets(pkg: string): readonly string[] {
  const scope = readChecked(
    'platform/build/workspace-cli-harness/port/solid-scope.json',
    isSolidScope
  );
  const targets = [
    ...scope.dirs,
    ...scope.files,
    ...(scope.reactivityDirs ?? []),
    ...(scope.noDestructureDirs ?? []),
  ];
  return targets.includes(pkg)
    ? [pkg]
    : targets.filter((path) => path.startsWith(`${pkg}/`));
}

function workspacePackages(): ReadonlyMap<string, WorkspacePackage> {
  const packages = new Map<string, WorkspacePackage>();
  for (const { dir, raw } of repositoryWorkspace().packages) {
    if (!isPackageManifest(raw))
      throw new Error(dir + '/package.json does not have the expected shape');
    if (raw.name !== undefined)
      packages.set(raw.name, { dir, deps: workspaceDeps(raw) });
  }
  return packages;
}

export type BiomeCheckOptions = {
  readonly scope: string;
  readonly keep: (
    packages: ReadonlyMap<string, WorkspacePackage>
  ) => ReadonlySet<string>;
  readonly flags: readonly string[];
  readonly targets: readonly string[];
  readonly targetDir?: string | undefined;
  readonly files?: readonly string[] | undefined;
};

export async function biomeOk(options: BiomeCheckOptions): Promise<boolean> {
  const { scope, keep, flags, targets, targetDir, files } = options;
  const packages = workspacePackages();
  const pluginScope =
    targetDir !== undefined && files !== undefined
      ? { targetDir, files }
      : undefined;
  const config = scopedBiomeConfig(
    readChecked('biome.json', isBiomeFile),
    [...packages.values()].map((p) => p.dir),
    keep(packages),
    pluginScope
  );
  const configPath = writeBiomeScope(REPO_ROOT, scope, config);
  try {
    let ok = true;
    for (const batch of argumentBatches(targets)) {
      const batchOk = await run(join(REPO_ROOT, 'node_modules/.bin/biome'), [
        'check',
        '--error-on-warnings',
        `--config-path=${configPath}`,
        ...flags,
        ...batch,
      ]);
      ok = batchOk && ok;
    }
    return ok;
  } finally {
    rmSync(configPath, { force: true });
  }
}

export function bunLintArgs(
  pkg: string,
  project: string | null,
  targets: readonly string[],
  fix = false
): string[] {
  const threads = process.env['VERIFY_LINT_THREADS'];
  return [
    'lint',
    '--no-script',
    '--type-aware',
    '--max-warnings=0',
    ...(project === null ? [] : [`--tsconfig=${join(pkg, project)}`]),
    ...(threads ? [`--threads=${threads}`] : []),
    ...(fix ? ['--fix'] : []),
    ...targets,
  ];
}

export function bunLintOk(
  pkg: string,
  targets: readonly string[]
): Promise<boolean> {
  const manifest = readChecked(`${pkg}/package.json`, isPackageManifest);
  return run(
    process.execPath,
    bunLintArgs(pkg, tcProject(manifest.scripts?.['tc']), targets)
  );
}
