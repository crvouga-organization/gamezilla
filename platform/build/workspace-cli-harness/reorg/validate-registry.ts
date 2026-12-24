#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join, resolve } from 'node:path';

export type Tier = 'product' | 'platform';
export type RegistryContext = {
  readonly id: string;
  readonly tier: Tier;
  readonly test: string;
  readonly specsFrom?: string | readonly string[] | null;
  readonly game?: boolean;
};
export type RegistryPackage = {
  readonly oldPath: string;
  readonly oldName: string;
  readonly tier: Tier;
  readonly context: string;
  readonly game?: string;
  readonly newName: string;
  readonly note?: string;
};
export type RegistryApp = {
  readonly oldPath: string;
  readonly oldName: string;
  readonly newName: string;
  readonly note?: string;
};
export type RegistrySpecFile = { readonly from: string; readonly to: string };
export type Registry = {
  readonly contexts: readonly RegistryContext[];
  readonly packages: readonly RegistryPackage[];
  readonly apps: readonly RegistryApp[];
  readonly specFiles?: readonly RegistrySpecFile[];
  readonly deleted?: readonly string[];
  readonly removeAfterMove?: readonly string[];
};
export type ValidationIssue = {
  readonly code: string;
  readonly message: string;
};
export type ValidationSummary = Readonly<
  Record<
    | 'contexts'
    | 'packages'
    | 'apps'
    | 'specFiles'
    | 'deleted'
    | 'errors'
    | 'warnings',
    number
  >
>;
export type ValidationResult = {
  readonly ok: boolean;
  readonly summary: ValidationSummary;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
};

type Manifest = Readonly<Record<string, unknown>>;
type Node = {
  readonly oldPath: string;
  readonly oldName: string;
  readonly tier: Tier | 'apps';
  readonly context: string | null;
  readonly game: string | null;
  readonly newName: string;
  readonly newFullName: string;
  readonly newPath: string;
  readonly manifest: Manifest | null;
};

const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ROOTS = ['apps', 'libs', 'pkgs'] as const;
const LAYER: Readonly<Record<string, string>> = {
  isomorphic: 'shared',
  shared: 'shared',
  server: 'server',
  client: 'client',
  harness: 'harness',
};
const add = (list: ValidationIssue[], code: string, message: string): void => {
  list.push({ code, message });
};
const isDir = (abs: string): boolean =>
  fs.existsSync(abs) && fs.statSync(abs).isDirectory();
export const findRepoRoot = (cwd = process.cwd()): string =>
  execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  }).trim();
export const normalizeRelPath = (raw: string): string =>
  raw.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
export const derivePackageFullName = (p: RegistryPackage): string =>
  `@${p.tier}/${p.newName}`;
export const derivePackageNewPath = (p: RegistryPackage): string =>
  p.game
    ? `product/games/${p.game}/${p.newName}`
    : `${p.tier}/${p.context}/${p.newName}`;
export const deriveAppFullName = (a: RegistryApp): string =>
  `@apps/${a.newName}`;
export const deriveAppNewPath = (a: RegistryApp): string => `apps/${a.newName}`;

function readManifest(absDir: string): Manifest | null {
  const file = join(absDir, 'package.json');
  if (!fs.existsSync(file)) return null;
  try {
    const val: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof val === 'object' && val !== null ? (val as Manifest) : null;
  } catch {
    return null;
  }
}

function discoverWorkspaces(repoRoot: string): readonly string[] {
  const out: string[] = [];
  for (const root of ROOTS) {
    const dir = join(repoRoot, root);
    if (!isDir(dir)) continue;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory() && fs.existsSync(join(dir, d.name, 'package.json'))) {
        out.push(`${root}/${d.name}`);
      }
    }
  }
  return out.sort();
}

function specsFromList(sf: RegistryContext['specsFrom']): readonly string[] {
  if (typeof sf === 'string') {
    const norm = normalizeRelPath(sf);
    return norm.length > 0 ? [norm] : [];
  }
  return Array.isArray(sf)
    ? sf.map(normalizeRelPath).filter((s) => s.length > 0)
    : [];
}

function manifestDeps(m: Manifest): readonly string[] {
  const deps = new Set<string>();
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const field = m[k];
    if (typeof field !== 'object' || field === null) continue;
    for (const dep of Object.keys(field as Record<string, unknown>)) {
      deps.add(dep);
    }
  }
  return [...deps].sort();
}

function buildNodes(repoRoot: string, reg: Registry): readonly Node[] {
  return [
    ...reg.packages.map((p): Node => {
      const oldPath = normalizeRelPath(p.oldPath);
      return {
        oldPath,
        oldName: p.oldName,
        tier: p.tier,
        context: p.context,
        game: p.game ?? null,
        newName: p.newName,
        newFullName: derivePackageFullName(p),
        newPath: derivePackageNewPath(p),
        manifest: readManifest(join(repoRoot, oldPath)),
      };
    }),
    ...reg.apps.map((a): Node => {
      const oldPath = normalizeRelPath(a.oldPath);
      return {
        oldPath,
        oldName: a.oldName,
        tier: 'apps',
        context: null,
        game: null,
        newName: a.newName,
        newFullName: deriveAppFullName(a),
        newPath: deriveAppNewPath(a),
        manifest: readManifest(join(repoRoot, oldPath)),
      };
    }),
  ];
}

function checkNodeManifests(
  repoRoot: string,
  nodes: readonly Node[],
  errors: ValidationIssue[]
): void {
  for (const n of nodes) {
    if (!fs.existsSync(join(repoRoot, n.oldPath, 'package.json'))) {
      add(errors, 'missing-old-path', `'${n.oldPath}' missing package.json`);
      continue;
    }
    const name =
      typeof n.manifest?.['name'] === 'string' ? n.manifest['name'] : null;
    if (name !== n.oldName) {
      add(
        errors,
        'manifest-name-mismatch',
        `${n.oldPath}: oldName '${n.oldName}' != '${name ?? '<missing>'}'`
      );
    }
  }
}

function checkWorkspaceCoverage(
  repoRoot: string,
  reg: Registry,
  nodes: readonly Node[],
  errors: ValidationIssue[]
): void {
  const counts = new Map<string, number>();
  const bump = (p: string): void => {
    counts.set(p, (counts.get(p) ?? 0) + 1);
  };
  for (const n of nodes) bump(n.oldPath);
  for (const d of reg.deleted ?? []) bump(normalizeRelPath(d));
  for (const ws of discoverWorkspaces(repoRoot)) {
    if ((counts.get(ws) ?? 0) === 0) {
      add(
        errors,
        'missing-workspace',
        `workspace '${ws}' missing from registry`
      );
    }
  }
  for (const [p, c] of [...counts.entries()].sort()) {
    if (c > 1) add(errors, 'duplicate-old-path', `'${p}' listed ${c} times`);
  }
  checkNodeManifests(repoRoot, nodes, errors);
}

function checkUniqueness(
  nodes: readonly Node[],
  errors: ValidationIssue[]
): void {
  const names = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const n of nodes) {
    const nk = n.newFullName.toLowerCase();
    const prevN = names.get(nk);
    if (prevN !== undefined) {
      add(
        errors,
        'duplicate-new-name',
        `'${n.newFullName}' (${prevN}, ${n.oldPath})`
      );
    } else names.set(nk, n.oldPath);

    const pk = n.newPath.toLowerCase();
    const prevP = paths.get(pk);
    if (prevP !== undefined) {
      add(
        errors,
        'duplicate-new-path',
        `'${n.newPath}' (${prevP}, ${n.oldPath})`
      );
    } else paths.set(pk, n.oldPath);
  }
}

function checkGameField(p: RegistryPackage, errors: ValidationIssue[]): void {
  if (p.game !== undefined && p.game !== '') {
    if (p.tier !== 'product' || p.context !== 'games') {
      add(
        errors,
        'invalid-game-row',
        `${p.oldPath}: game '${p.game}' needs product/games`
      );
    }
    if (!KEBAB.test(p.game)) {
      add(
        errors,
        'invalid-game-name',
        `${p.oldPath}: game '${p.game}' not kebab-case`
      );
    }
  } else if (p.context === 'games') {
    add(
      errors,
      'missing-game-field',
      `${p.oldPath}: context 'games' needs game`
    );
  }
}

function checkContexts(reg: Registry, errors: ValidationIssue[]): void {
  const map = new Map<string, RegistryContext>();
  for (const c of reg.contexts) {
    const k = c.id.toLowerCase();
    if (map.has(k))
      add(errors, 'duplicate-context', `duplicate context '${c.id}'`);
    else map.set(k, c);
  }
  for (const p of reg.packages) {
    const c = map.get(p.context.toLowerCase());
    if (c === undefined || c.id !== p.context) {
      add(
        errors,
        'unknown-context',
        `${p.oldPath}: unknown context '${p.context}'`
      );
    } else if (c.tier !== p.tier) {
      add(
        errors,
        'context-tier-mismatch',
        `${p.oldPath}: tier '${p.tier}' != '${c.tier}'`
      );
    }
    checkGameField(p, errors);
  }
}

function checkLayerSuffix(n: Node, errors: ValidationIssue[]): void {
  if (n.tier === 'apps' || n.manifest === null) return;
  const cat =
    typeof n.manifest['category'] === 'string' ? n.manifest['category'] : '';
  const layer = Object.hasOwn(LAYER, cat) ? LAYER[cat] : undefined;
  if (layer === undefined) {
    add(
      errors,
      'invalid-manifest-category',
      `${n.oldPath}: bad category '${cat}'`
    );
    return;
  }
  const rawLang =
    typeof n.manifest['language'] === 'string' ? n.manifest['language'] : '';
  const lang = rawLang.length > 0 ? rawLang : 'typescript';
  const suffix = lang === 'typescript' ? `-${layer}` : `-${layer}-${lang}`;
  if (!n.newName.endsWith(suffix)) {
    add(
      errors,
      'invalid-layer-suffix',
      `${n.oldPath}: '${n.newName}' must end '${suffix}'`
    );
  }
}

function checkNaming(
  nodes: readonly Node[],
  errors: ValidationIssue[],
  warnings: ValidationIssue[]
): void {
  for (const n of nodes) {
    if (!KEBAB.test(n.newName)) {
      add(
        errors,
        'invalid-new-name',
        `${n.oldPath}: '${n.newName}' not kebab-case`
      );
    }
    if (n.newName.endsWith('-ts')) {
      add(
        errors,
        'forbidden-ts-suffix',
        `${n.oldPath}: '${n.newName}' ends in '-ts'`
      );
    }
    if (n.newName.includes('-root-')) {
      add(
        warnings,
        'root-in-name',
        `${n.oldPath}: '${n.newName}' contains '-root-'`
      );
    }
    checkLayerSuffix(n, errors);
  }
}

function checkEdge(from: Node, to: Node, errors: ValidationIssue[]): void {
  if (from.tier === 'platform' && to.tier === 'product') {
    add(
      errors,
      'tier-violation',
      `platform/${from.newName} -> product/${to.newName}`
    );
  } else if (to.tier === 'apps' && from.tier !== 'apps') {
    add(
      errors,
      'tier-violation',
      `${from.tier}/${from.newName} -> apps/${to.newName}`
    );
  }
  if (from.game === null) return;
  if (to.game !== null && to.game !== from.game) {
    add(
      errors,
      'games-violation',
      `product/games/${from.game}/${from.newName} -> product/games/${to.game}/${to.newName}`
    );
  } else if (to.context === 'game-catalog') {
    add(
      errors,
      'games-violation',
      `product/games/${from.game}/${from.newName} -> ${to.tier}/game-catalog/${to.newName}`
    );
  }
}

function checkDeps(nodes: readonly Node[], errors: ValidationIssue[]): void {
  const byOld = new Map(nodes.map((n) => [n.oldName, n]));
  for (const from of nodes) {
    if (from.manifest === null) continue;
    for (const dep of manifestDeps(from.manifest)) {
      const to = byOld.get(dep);
      if (to !== undefined) checkEdge(from, to, errors);
    }
  }
}

function collectClaims(
  repoRoot: string,
  reg: Registry,
  errors: ValidationIssue[]
): Map<string, string[]> {
  const claims = new Map<string, string[]>();
  const claim = (rel: string, owner: string): void => {
    const list = claims.get(rel) ?? [];
    list.push(owner);
    claims.set(rel, list);
  };
  for (const c of reg.contexts) {
    for (const rel of specsFromList(c.specsFrom)) {
      if (!isDir(join(repoRoot, rel))) {
        add(
          errors,
          'missing-specs-from',
          `context '${c.id}': missing '${rel}'`
        );
      }
      claim(rel, `context:${c.id}`);
    }
  }
  for (const d of reg.deleted ?? []) {
    const rel = normalizeRelPath(d);
    if (rel.startsWith('specs/')) claim(rel, 'deleted');
  }
  return claims;
}

function checkSpecs(
  repoRoot: string,
  reg: Registry,
  errors: ValidationIssue[]
): void {
  const claims = collectClaims(repoRoot, reg, errors);
  for (const [rel, owners] of [...claims.entries()].sort()) {
    if (owners.length > 1) {
      add(
        errors,
        'duplicate-spec-dir',
        `'${rel}' claimed by ${owners.join(', ')}`
      );
    }
  }
  const specsDir = join(repoRoot, 'specs');
  if (isDir(specsDir)) {
    const dirs = fs
      .readdirSync(specsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const name of dirs) {
      if ((claims.get(`specs/${name}`)?.length ?? 0) === 0) {
        add(errors, 'unclaimed-spec-dir', `'specs/${name}' is unclaimed`);
      }
    }
  }
  for (const sf of reg.specFiles ?? []) {
    const fromRel = normalizeRelPath(sf.from);
    if (!fs.existsSync(join(repoRoot, fromRel))) {
      add(errors, 'missing-spec-file', `specFiles.from '${fromRel}' missing`);
    }
    if (normalizeRelPath(sf.to).length === 0) {
      add(errors, 'invalid-spec-file', `specFiles '${fromRel}' has empty 'to'`);
    }
  }
}

export function validateRegistry(options: {
  readonly repoRoot: string;
  readonly registry: Registry;
}): ValidationResult {
  const { repoRoot, registry } = options;
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const nodes = buildNodes(repoRoot, registry);
  checkWorkspaceCoverage(repoRoot, registry, nodes, errors);
  checkUniqueness(nodes, errors);
  checkContexts(registry, errors);
  checkNaming(nodes, errors, warnings);
  checkDeps(nodes, errors);
  checkSpecs(repoRoot, registry, errors);
  return {
    ok: errors.length === 0,
    summary: {
      contexts: registry.contexts.length,
      packages: registry.packages.length,
      apps: registry.apps.length,
      specFiles: (registry.specFiles ?? []).length,
      deleted: (registry.deleted ?? []).length,
      errors: errors.length,
      warnings: warnings.length,
    },
    errors,
    warnings,
  };
}

export function formatSummaryLine(s: ValidationSummary): string {
  return `summary: contexts=${s.contexts} packages=${s.packages} apps=${s.apps} specFiles=${s.specFiles} deleted=${s.deleted} errors=${s.errors} warnings=${s.warnings}`;
}

function main(): void {
  const argv = process.argv.slice(2);
  let regArg: string | undefined;
  let rootArg: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--registry') regArg = argv[++i];
    else if (a === '--root') rootArg = argv[++i];
    else throw new Error(`Unknown argument: ${a ?? ''}`);
  }
  const repoRoot = rootArg ? resolve(rootArg) : findRepoRoot();
  const regPath = regArg
    ? resolve(regArg)
    : join(repoRoot, 'platform/build/workspace-cli-harness/reorg/registry.json');
  const registry = JSON.parse(fs.readFileSync(regPath, 'utf8')) as Registry;
  const result = validateRegistry({ repoRoot, registry });
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    for (const w of result.warnings) {
      process.stdout.write(`WARN  [${w.code}] ${w.message}\n`);
    }
    for (const e of result.errors) {
      process.stdout.write(`ERROR [${e.code}] ${e.message}\n`);
    }
    process.stdout.write(`${formatSummaryLine(result.summary)}\n`);
  }
  if (!result.ok) process.exit(1);
}

if (import.meta.main) main();
