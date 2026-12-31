import { posix } from 'node:path';
import ts from 'typescript';
import {
  BANNED_CATCH_ALL_STEMS,
  isOwnedProductionModule,
  SOURCE_EXT_RE,
  SRP_THRESHOLDS,
  type SrpFinding,
  type SrpManifest,
  type SrpPackageInput,
  type SrpSourceFile,
} from './rules';

function stripExt(path: string): string {
  return path.replace(SOURCE_EXT_RE, '');
}

function extractStem(packageName: string): string {
  const short = packageName.includes('/')
    ? (packageName.split('/')[1] ?? packageName)
    : packageName;
  return short
    .replace(/-(?:ts|swift|py|rs|go)$/, '')
    .replace(/-(?:client|server|shared|harness)$/, '');
}

function checkPackageName(pkg: string, manifest: SrpManifest): SrpFinding[] {
  const name = manifest.name ?? pkg;
  const stem = extractStem(name);
  if (!BANNED_CATCH_ALL_STEMS.has(stem)) return [];
  return [
    {
      rule: 'SRP-PKG-NAME',
      target: pkg,
      message: `package "${name}" uses generic catch-all stem "${stem}"`,
      remedy:
        'name the package after the single domain responsibility it owns (never tools/utils/helpers/common)',
    },
  ];
}

function checkFileCount(
  pkg: string,
  owned: readonly SrpSourceFile[]
): SrpFinding[] {
  if (owned.length <= SRP_THRESHOLDS.maxPackageFiles) return [];
  return [
    {
      rule: 'SRP-PKG-FILES',
      target: pkg,
      message: `package owns ${String(owned.length)} production/script files (max ${String(SRP_THRESHOLDS.maxPackageFiles)})`,
      remedy: 'split cohesive vertical slices into dedicated packages',
    },
  ];
}

const REQUIRED_BY_OTHER_RULES: ReadonlySet<string> = new Set([
  'typescript',
  '@typescript/native',
  '@platform/assert-shared',
  '@platform/clock-client',
]);

function countNonTypeDependencies(manifest: SrpManifest): number {
  const names = new Set<string>();
  for (const section of [manifest.dependencies, manifest.devDependencies]) {
    for (const dep of Object.keys(section ?? {})) {
      if (dep.startsWith('@types/') || REQUIRED_BY_OTHER_RULES.has(dep))
        continue;
      names.add(dep);
    }
  }
  return names.size;
}

function checkDependencyFanOut(
  pkg: string,
  manifest: SrpManifest
): SrpFinding[] {
  const count = countNonTypeDependencies(manifest);
  if (count <= SRP_THRESHOLDS.maxPackageDependencies) return [];
  return [
    {
      rule: 'SRP-PKG-DEPS',
      target: pkg,
      message: `package declares ${String(count)} direct dependencies (max ${String(SRP_THRESHOLDS.maxPackageDependencies)})`,
      remedy:
        'split unrelated responsibilities so each package pulls in only the dependencies for one job',
    },
  ];
}

function resolveRelativeTarget(
  fromPath: string,
  specifier: string,
  knownKeys: ReadonlySet<string>
): string | undefined {
  const base = stripExt(
    posix.normalize(posix.join(posix.dirname(fromPath), specifier))
  );
  if (knownKeys.has(base)) return base;
  const indexKey = `${base}/index`;
  return knownKeys.has(indexKey) ? indexKey : undefined;
}

function selfTargets(
  manifest: SrpManifest,
  specifier: string
): readonly unknown[] {
  const { name, exports } = manifest;
  if (
    !name ||
    !specifier.startsWith(name + '/') ||
    typeof exports !== 'object' ||
    exports === null
  )
    return [];
  const key = '.' + specifier.slice(name.length);
  const map: Record<string, unknown> = Object.fromEntries(
    Object.entries(exports)
  );
  const value = Object.hasOwn(map, key) ? map[key] : map['./*'];
  return Array.isArray(value) ? value : [value];
}

function resolveSelfTarget(
  manifest: SrpManifest,
  specifier: string,
  knownKeys: ReadonlySet<string>
) {
  const subpath = specifier.slice((manifest.name?.length ?? 0) + 1);
  for (const pattern of selfTargets(manifest, specifier)) {
    if (typeof pattern !== 'string' || !pattern.startsWith('./')) continue;
    const key = stripExt(pattern.slice(2).replaceAll('*', () => subpath));
    if (knownKeys.has(key)) return key;
  }
  return undefined;
}

function buildImportGraph(
  manifest: SrpManifest,
  files: readonly SrpSourceFile[]
): ReadonlyMap<string, Set<string>> {
  const keyByPath = new Map(
    files.map((file) => [file.path, stripExt(file.path)])
  );
  const knownKeys = new Set(keyByPath.values());
  const adjacency = new Map<string, Set<string>>();
  for (const key of knownKeys) adjacency.set(key, new Set());
  for (const file of files) {
    const fromKey = keyByPath.get(file.path);
    if (fromKey === undefined) continue;
    const { importedFiles } = ts.preProcessFile(file.text, true, true);
    for (const { fileName: specifier } of importedFiles) {
      const toKey = specifier.startsWith('.')
        ? resolveRelativeTarget(file.path, specifier, knownKeys)
        : resolveSelfTarget(manifest, specifier, knownKeys);
      if (toKey === undefined || toKey === fromKey) continue;
      adjacency.get(fromKey)?.add(toKey);
      adjacency.get(toKey)?.add(fromKey);
    }
  }
  return adjacency;
}

function walkComponent(
  start: string,
  adjacency: ReadonlyMap<string, Set<string>>,
  visited: Set<string>
): void {
  const maxSteps = adjacency.size;
  visited.add(start);
  const stack = [start];
  for (let step = 0; step < maxSteps && stack.length > 0; step += 1) {
    const current = stack.pop();
    if (current === undefined) break;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      stack.push(neighbor);
    }
  }
}

function countConnectedComponents(
  adjacency: ReadonlyMap<string, Set<string>>
): number {
  const visited = new Set<string>();
  let components = 0;
  for (const start of adjacency.keys()) {
    if (visited.has(start)) continue;
    components += 1;
    walkComponent(start, adjacency, visited);
  }
  return components;
}

function checkInternalCohesion(
  pkg: string,
  manifest: SrpManifest,
  owned: readonly SrpSourceFile[]
): SrpFinding[] {
  const nonBarrel = owned.filter(
    (file) => !/\/index\.[cm]?[jt]sx?$/.test(file.path)
  );
  if (nonBarrel.length < SRP_THRESHOLDS.minFilesForCohesionCheck) return [];
  const components = countConnectedComponents(
    buildImportGraph(manifest, nonBarrel)
  );
  if (components <= SRP_THRESHOLDS.maxDisconnectedComponents) return [];
  return [
    {
      rule: 'SRP-PKG-COHESION',
      target: pkg,
      message: `internal import graph fractures into ${String(components)} disconnected islands (max ${String(SRP_THRESHOLDS.maxDisconnectedComponents)})`,
      remedy:
        'each disconnected cluster of modules has its own reason to change; extract it into its own package',
    },
  ];
}

function checkPrefixClusters(
  pkg: string,
  owned: readonly SrpSourceFile[]
): SrpFinding[] {
  const counts = new Map<string, number>();
  for (const file of owned) {
    const base = posix.basename(stripExt(file.path));
    const dash = base.indexOf('-');
    if (dash <= 1) continue;
    const prefix = base.slice(0, dash);
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  const clusters = [...counts.entries()]
    .filter(([, count]) => count >= SRP_THRESHOLDS.minFilesPerPrefixCluster)
    .map(([prefix, count]) => `${prefix}-* (${String(count)})`)
    .sort();
  if (clusters.length <= SRP_THRESHOLDS.maxPrefixClusters) return [];
  return [
    {
      rule: 'SRP-PKG-PREFIX-CLUSTER',
      target: pkg,
      message: `package contains ${String(clusters.length)} distinct prefix clusters: ${clusters.join(', ')}`,
      remedy:
        'extract each multi-file domain prefix into its own focused package',
    },
  ];
}

export function packageCohesionFindings(
  input: SrpPackageInput
): readonly SrpFinding[] {
  const owned = input.modules.filter((file) =>
    isOwnedProductionModule(file.path)
  );
  return [
    ...checkPackageName(input.pkg, input.manifest),
    ...checkFileCount(input.pkg, owned),
    ...checkDependencyFanOut(input.pkg, input.manifest),
    ...checkInternalCohesion(input.pkg, input.manifest, owned),
    ...checkPrefixClusters(input.pkg, owned),
  ];
}
