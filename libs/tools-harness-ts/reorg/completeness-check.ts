#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export type Registry = {
  readonly contexts: readonly {
    readonly id: string;
    readonly tier: 'product' | 'platform';
    readonly test: string;
    readonly specsFrom?: string | readonly string[] | null;
    readonly game?: boolean;
  }[];
  readonly packages: readonly {
    readonly oldPath: string;
    readonly oldName: string;
    readonly tier: 'product' | 'platform';
    readonly context: string;
    readonly game?: string;
    readonly newName: string;
  }[];
  readonly apps: readonly {
    readonly oldPath: string;
    readonly oldName: string;
    readonly newName: string;
  }[];
  readonly specFiles?: readonly {
    readonly from: string;
    readonly to: string;
  }[];
  readonly deleted?: readonly string[];
  readonly removeAfterMove?: readonly string[];
};
export type CheckStatus = 'PASS' | 'FAIL' | 'SKIP';
export type CheckResult = {
  readonly name: string;
  readonly status: CheckStatus;
  readonly summary: string;
  readonly details: readonly string[];
};
export type DiskManifest = {
  readonly relDir: string;
  readonly tier: 'apps' | 'product' | 'platform';
  readonly context: string | null;
  readonly game: string | null;
  readonly dirName: string;
  readonly name: string | null;
  readonly deps: readonly string[];
};
export const ALL_CHECKS = [
  'old-references',
  'old-dirs-removed',
  'manifest-layout',
  'context-dirs',
  'tier-rule',
  'games-rule',
  'git-renames',
  'gitignore',
  'stored-names',
] as const;
export type CheckName = (typeof ALL_CHECKS)[number];

const OLD_DIRS = [`li${'bs'}`, `pk${'gs'}`] as const;
const OLD_SCOPES = [`@${OLD_DIRS[0]}/`, `@${OLD_DIRS[1]}/`] as const;
const VALUE_FLAGS = new Set([
  '--root',
  '--registry',
  '--base',
  '--ignore-baseline',
  '--write-ignore-baseline',
  '--stored-before',
  '--stored-after',
]);

export function findRepoRoot(cwd = process.cwd()): string {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  }).trim();
}
const norm = (p: string): string =>
  p.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
const git = (cwd: string, args: readonly string[]): string =>
  execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
const tracked = (root: string): readonly string[] =>
  git(root, ['ls-files'])
    .split('\n')
    .filter((l) => l.length > 0);
const res = (
  name: string,
  status: CheckStatus,
  summary: string,
  details: readonly string[] = []
): CheckResult => ({ name, status, summary, details });
const pkgPath = (p: Registry['packages'][number]): string =>
  p.game
    ? `product/games/${p.game}/${p.newName}`
    : `${p.tier}/${p.context}/${p.newName}`;
const isDir = (p: string): boolean =>
  fs.existsSync(p) && fs.statSync(p).isDirectory();
const childDirs = (dir: string): readonly string[] =>
  isDir(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => d.name)
        .sort()
    : [];

export function findRegistryByContent(
  root: string
): { readonly relPath: string; readonly registry: Registry } | null {
  for (const relPath of tracked(root).filter((p) =>
    p.endsWith('registry.json')
  )) {
    const abs = join(root, relPath);
    if (!fs.existsSync(abs)) continue;
    try {
      const v: unknown = JSON.parse(fs.readFileSync(abs, 'utf8'));
      const r =
        typeof v === 'object' && v !== null
          ? (v as Record<string, unknown>)
          : null;
      if (
        r &&
        Array.isArray(r['contexts']) &&
        Array.isArray(r['packages']) &&
        Array.isArray(r['apps'])
      ) {
        return { relPath, registry: v as Registry };
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function isExemptFromOldRefCheck(
  rel: string,
  regRel: string | null
): boolean {
  const n = norm(rel);
  if (n === 'docs/PACKAGE_REORGANIZATION.md') return true;
  if (regRel !== null) {
    const rn = norm(regRel);
    if (
      n === rn ||
      (basename(dirname(rn)) === 'reorg' && n.startsWith(`${dirname(rn)}/`))
    ) {
      return true;
    }
  }
  return (
    /(?:^|\/)(?:CHANGELOG|HISTORY|RELEASES)[^/]*\.md$/i.test(n) ||
    /^docs\/(?:release-history|releases|audits)\//.test(n) ||
    /(?:^|\/)release-history\//.test(n)
  );
}

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildOldRefPattern(reg: Registry | null): RegExp {
  const parts: string[] = [
    ...OLD_SCOPES.map(esc),
    `(?<![A-Za-z0-9_@-])(?:${OLD_DIRS.join('|')})/[A-Za-z0-9][A-Za-z0-9._-]*(?![A-Za-z0-9_-])`,
  ];
  const oldApps = new Set<string>();
  for (const a of reg?.apps ?? []) {
    const o = norm(a.oldPath);
    if (o !== `apps/${a.newName}`) oldApps.add(o);
  }
  for (const d of reg?.deleted ?? []) {
    if (norm(d).startsWith('apps/')) oldApps.add(norm(d));
  }
  for (const a of [...oldApps].sort()) {
    parts.push(`(?<![A-Za-z0-9_@-])${esc(a)}(?![A-Za-z0-9_-])`);
  }
  return new RegExp(parts.join('|'), 'g');
}

export function countOldReferencesInText(text: string, pat: RegExp): number {
  let n = 0;
  pat.lastIndex = 0;
  while (pat.exec(text) !== null) n += 1;
  return n;
}

export function checkOldReferences(
  root: string,
  reg: Registry | null,
  regRel: string | null
): CheckResult {
  const pat = buildOldRefPattern(reg);
  const hits: { readonly p: string; readonly n: number }[] = [];
  for (const rel of tracked(root)) {
    if (isExemptFromOldRefCheck(rel, regRel)) continue;
    const abs = join(root, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const buf = fs.readFileSync(abs);
    if (buf.subarray(0, 8192).includes(0)) continue;
    const n = countOldReferencesInText(buf.toString('utf8'), pat);
    if (n > 0) hits.push({ p: rel, n });
  }
  if (hits.length === 0)
    return res('old-references', 'PASS', 'no old refs found');
  const details = hits.slice(0, 50).map((h) => `${h.p}: ${h.n}`);
  if (hits.length > 50) details.push(`... and ${hits.length - 50} more files`);
  return res(
    'old-references',
    'FAIL',
    `${hits.length} files contain old refs`,
    details
  );
}

export function checkOldDirsRemoved(root: string): CheckResult {
  const dirs = [...OLD_DIRS, 'specs'];
  const counts = new Map<string, number>();
  for (const f of tracked(root)) {
    for (const d of dirs) {
      if (f.startsWith(`${d}/`)) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
  }
  if (counts.size === 0)
    return res('old-dirs-removed', 'PASS', 'old dirs not tracked');
  const details = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, n]) => `${d}/: ${n} tracked files`);
  return res(
    'old-dirs-removed',
    'FAIL',
    `${counts.size} old dirs still tracked`,
    details
  );
}

function readManifest(
  abs: string,
  meta: Omit<DiskManifest, 'name' | 'deps'>
): DiskManifest {
  const raw: unknown = JSON.parse(
    fs.readFileSync(join(abs, 'package.json'), 'utf8')
  );
  const rec =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const deps = new Set<string>();
  for (const f of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const obj = rec[f];
    if (typeof obj === 'object' && obj !== null) {
      for (const k of Object.keys(obj as Record<string, unknown>)) deps.add(k);
    }
  }
  return {
    ...meta,
    name: typeof rec['name'] === 'string' ? rec['name'] : null,
    deps: [...deps].sort(),
  };
}

function scanChildren(
  root: string,
  parent: string,
  meta: Pick<DiskManifest, 'tier' | 'context' | 'game'>,
  out: DiskManifest[]
): void {
  for (const dirName of childDirs(join(root, parent))) {
    const relDir = `${parent}/${dirName}`;
    if (fs.existsSync(join(root, relDir, 'package.json'))) {
      out.push(readManifest(join(root, relDir), { relDir, ...meta, dirName }));
    }
  }
}

export function scanNewLayoutManifests(root: string): {
  readonly manifests: readonly DiskManifest[];
  readonly misplaced: readonly string[];
} {
  const manifests: DiskManifest[] = [];
  const misplaced: string[] = [];
  const forbid = (rel: string): void => {
    if (fs.existsSync(join(root, rel, 'package.json')))
      misplaced.push(`${rel}/package.json`);
  };
  forbid('apps');
  scanChildren(
    root,
    'apps',
    { tier: 'apps', context: null, game: null },
    manifests
  );
  for (const tier of ['platform', 'product'] as const) {
    forbid(tier);
    for (const ctx of childDirs(join(root, tier))) {
      const ctxRel = `${tier}/${ctx}`;
      forbid(ctxRel);
      if (tier === 'product' && ctx === 'games') {
        for (const g of childDirs(join(root, ctxRel))) {
          forbid(`${ctxRel}/${g}`);
          scanChildren(
            root,
            `${ctxRel}/${g}`,
            { tier, context: 'games', game: g },
            manifests
          );
        }
      } else
        scanChildren(
          root,
          ctxRel,
          { tier, context: ctx, game: null },
          manifests
        );
    }
  }
  return { manifests, misplaced };
}

export function checkManifestLayout(root: string): CheckResult {
  const { manifests, misplaced } = scanNewLayoutManifests(root);
  const errs = [...misplaced];
  for (const m of manifests) {
    const exp = `@${m.tier}/${m.dirName}`;
    if (m.name !== exp)
      errs.push(`${m.relDir}: '${m.name ?? '<missing>'}' != '${exp}'`);
  }
  if (manifests.length === 0 && errs.length === 0)
    errs.push('no manifests found');
  return res(
    'manifest-layout',
    errs.length === 0 ? 'PASS' : 'FAIL',
    errs.length === 0
      ? `${manifests.length} manifests valid`
      : `${errs.length} layout errors`,
    errs
  );
}

function checkGamesDir(
  root: string,
  games: ReadonlySet<string>,
  errs: string[]
): void {
  const dir = join(root, 'product/games');
  if (!isDir(dir)) return;
  for (const e of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    if (!e.isDirectory()) {
      if (e.name !== 'README.md')
        errs.push(`product/games/${e.name}: unexpected file`);
      continue;
    }
    if (!games.has(e.name))
      errs.push(`product/games/${e.name}: unregistered game`);
    if (fs.existsSync(join(dir, e.name, 'package.json')))
      errs.push(`product/games/${e.name}: unexpected package.json`);
  }
}

export function checkContextDirs(
  root: string,
  reg: Registry | null
): CheckResult {
  if (!reg) return res('context-dirs', 'FAIL', 'registry.json not found');
  const prod = new Set(
    reg.contexts.filter((c) => c.tier === 'product' && !c.game).map((c) => c.id)
  );
  const plat = new Set(
    reg.contexts.filter((c) => c.tier === 'platform').map((c) => c.id)
  );
  const games = new Set([
    ...reg.packages.flatMap((p) => (p.game ? [p.game] : [])),
    ...reg.contexts.filter((c) => c.game).map((c) => c.id),
  ]);
  const errs: string[] = [];
  for (const [tier, ok] of [
    ['product', prod],
    ['platform', plat],
  ] as const) {
    for (const d of childDirs(join(root, tier))) {
      if (!ok.has(d)) errs.push(`${tier}/${d}: unregistered ${tier} context`);
      if (!fs.existsSync(join(root, tier, d, 'README.md')))
        errs.push(`${tier}/${d}: missing README.md`);
    }
  }
  checkGamesDir(root, games, errs);
  return res(
    'context-dirs',
    errs.length === 0 ? 'PASS' : 'FAIL',
    errs.length === 0
      ? 'all context dirs valid'
      : `${errs.length} context dir errors`,
    errs
  );
}

function checkEdge(
  from: DiskManifest,
  to: DiskManifest,
  tierErrs: string[],
  gameErrs: string[]
): void {
  if (from.tier === 'platform' && to.tier === 'product')
    tierErrs.push(`platform/${from.dirName} -> product/${to.dirName}`);
  else if (to.tier === 'apps')
    tierErrs.push(`${from.tier}/${from.dirName} -> apps/${to.dirName}`);
  if (!from.game) return;
  if (to.game && to.game !== from.game) {
    gameErrs.push(
      `product/games/${from.game}/${from.dirName} -> product/games/${to.game}/${to.dirName}`
    );
  } else if (to.context === 'game-catalog') {
    gameErrs.push(
      `product/games/${from.game}/${from.dirName} -> ${to.tier}/game-catalog/${to.dirName}`
    );
  }
}

export function evaluateTierAndGames(manifests: readonly DiskManifest[]): {
  readonly tierErrors: readonly string[];
  readonly gamesErrors: readonly string[];
} {
  const byName = new Map(
    manifests.filter((m) => m.name !== null).map((m) => [m.name as string, m])
  );
  const tierErrors: string[] = [];
  const gamesErrors: string[] = [];
  for (const from of manifests) {
    for (const dep of from.deps) {
      const to = byName.get(dep);
      if (to) checkEdge(from, to, tierErrors, gamesErrors);
    }
  }
  return { tierErrors, gamesErrors };
}

export function parseRenameStatus(diff: string): ReadonlySet<string> {
  const out = new Set<string>();
  for (const line of diff.split('\n')) {
    const oldFile = line.startsWith('R') ? line.split('\t')[1] : undefined;
    if (oldFile) out.add(oldFile);
  }
  return out;
}

export function computeRenamePercent(
  oldFiles: readonly string[],
  renamed: ReadonlySet<string>
) {
  const missing = oldFiles.filter((f) => !renamed.has(f));
  const renamedCount = oldFiles.length - missing.length;
  const pct =
    oldFiles.length === 0 ? 100 : (renamedCount / oldFiles.length) * 100;
  return { pct, renamedCount, missing };
}

function readRenameDiff(root: string, base: string): string {
  const baseArgs = [
    '-c',
    'diff.renameLimit=0',
    'diff',
    '-M50%',
    '--name-status',
  ];
  if (git(root, ['status', '--porcelain']).trim().length > 0) {
    return `${git(root, [...baseArgs, base])}\n${git(root, [...baseArgs, '--cached', base])}`;
  }
  try {
    return git(root, [...baseArgs, `${base}...HEAD`]);
  } catch {
    return git(root, [...baseArgs, base, 'HEAD']);
  }
}

export function checkGitRenames(
  root: string,
  base: string,
  reg: Registry | null
): CheckResult {
  if (!reg) return res('git-renames', 'FAIL', 'registry.json not found');
  const moving = [
    ...reg.packages
      .filter((p) => norm(p.oldPath) !== pkgPath(p))
      .map((p) => norm(p.oldPath)),
    ...reg.apps
      .filter((a) => norm(a.oldPath) !== `apps/${a.newName}`)
      .map((a) => norm(a.oldPath)),
  ];
  const del = (reg.deleted ?? []).map(norm);
  const rem = new Set((reg.removeAfterMove ?? []).map(norm));
  const oldFiles = git(root, ['ls-tree', '-r', '--name-only', base])
    .split('\n')
    .filter(
      (f) =>
        f.length > 0 &&
        !rem.has(f) &&
        !del.some((d) => f === d || f.startsWith(`${d}/`)) &&
        moving.some((m) => f.startsWith(`${m}/`))
    );
  const { pct, renamedCount, missing } = computeRenamePercent(
    oldFiles,
    parseRenameStatus(readRenameDiff(root, base))
  );
  return res(
    'git-renames',
    pct >= 99 ? 'PASS' : 'FAIL',
    `${pct.toFixed(2)}% (${renamedCount}/${oldFiles.length}) recorded as renames`,
    pct >= 99 ? [] : missing.slice(0, 20)
  );
}

export function mapOldPathThroughRegistry(
  raw: string,
  reg: Registry
): string | null {
  const slash = raw.endsWith('/');
  const clean = norm(raw);
  if (
    (reg.deleted ?? []).some(
      (d) => clean === norm(d) || clean.startsWith(`${norm(d)}/`)
    )
  ) {
    return null;
  }
  const map: { readonly from: string; readonly to: string }[] = [
    ...reg.packages.map((p) => ({ from: norm(p.oldPath), to: pkgPath(p) })),
    ...reg.apps.map((a) => ({
      from: norm(a.oldPath),
      to: `apps/${a.newName}`,
    })),
    ...(reg.specFiles ?? []).map((s) => ({
      from: norm(s.from),
      to: norm(s.to),
    })),
  ];
  for (const c of reg.contexts) {
    const list =
      typeof c.specsFrom === 'string'
        ? [c.specsFrom]
        : Array.isArray(c.specsFrom)
          ? c.specsFrom
          : [];
    const to = c.game
      ? `product/games/${c.id}/specs`
      : `${c.tier}/${c.id}/specs`;
    for (const s of list) map.push({ from: norm(s), to });
  }
  map.sort((a, b) => b.from.length - a.from.length);
  let out = clean;
  for (const m of map) {
    if (clean === m.from) {
      out = m.to;
      break;
    }
    if (clean.startsWith(`${m.from}/`)) {
      out = `${m.to}${clean.slice(m.from.length)}`;
      break;
    }
  }
  return slash ? `${out}/` : out;
}

function checkIgnoreBatch(
  root: string,
  paths: readonly string[]
): ReadonlySet<string> {
  if (paths.length === 0) return new Set();
  const proc = Bun.spawnSync(['git', 'check-ignore', '--no-index', '--stdin'], {
    cwd: root,
    stdin: new TextEncoder().encode(`${paths.join('\n')}\n`),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return new Set(
    new TextDecoder()
      .decode(proc.stdout)
      .split('\n')
      .filter((l) => l.length > 0)
  );
}

const fillGlobs = (s: string): string =>
  s.replaceAll('**', 'a/b').replaceAll('*', 'sample').replaceAll('?', 'x');

function expandGitignore(root: string): readonly string[] {
  const file = join(root, '.gitignore');
  if (!fs.existsSync(file)) return [];
  const probes = new Set<string>();
  const oldRootRe = new RegExp(`^(apps|${OLD_DIRS.join('|')})/([^/]+)(/.*)?$`);
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const stripped = line.startsWith('/') ? line.slice(1) : line;
    const m = oldRootRe.exec(stripped);
    if (!m) {
      const c = fillGlobs(stripped);
      if (c) probes.add(c);
      continue;
    }
    const [, r = '', seg = '', rest = ''] = m;
    if (seg === '*') {
      for (const ws of childDirs(join(root, r)))
        probes.add(`${r}/${ws}${fillGlobs(rest)}`);
    } else if (fs.existsSync(join(root, r, seg))) {
      probes.add(`${r}/${seg}${fillGlobs(rest)}`);
    }
  }
  return [...probes].sort();
}

export function writeIgnoreBaseline(root: string, outPath: string): number {
  const existing = git(root, [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
  ])
    .split('\n')
    .filter((l) => l.length > 0);
  const candidates = [
    ...new Set([...existing, ...expandGitignore(root)]),
  ].sort();
  const verified = [...checkIgnoreBatch(root, candidates)].sort();
  const abs = resolve(outPath);
  fs.mkdirSync(dirname(abs), { recursive: true });
  fs.writeFileSync(
    abs,
    verified.length > 0 ? `${verified.join('\n')}\n` : '',
    'utf8'
  );
  return verified.length;
}

export function checkGitignoreBaseline(
  root: string,
  file: string,
  reg: Registry | null
): CheckResult {
  if (!reg) return res('gitignore', 'FAIL', 'registry.json not found');
  const lines = fs
    .readFileSync(resolve(file), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const pairs: { readonly oldPath: string; readonly newPath: string }[] = [];
  for (const l of lines) {
    const mapped = mapOldPathThroughRegistry(l, reg);
    if (mapped !== null) pairs.push({ oldPath: l, newPath: mapped });
  }
  const ignored = checkIgnoreBatch(
    root,
    pairs.map((p) => p.newPath)
  );
  const missing = pairs.filter((p) => !ignored.has(p.newPath));
  return res(
    'gitignore',
    missing.length === 0 ? 'PASS' : 'FAIL',
    missing.length === 0
      ? `all ${pairs.length} mapped paths ignored`
      : `${missing.length}/${pairs.length} paths not ignored`,
    missing.slice(0, 50).map((m) => `${m.newPath} (from ${m.oldPath})`)
  );
}

export function compareStoredNameLists(
  beforeText: string,
  afterText: string
): CheckResult {
  const toSet = (t: string): Set<string> =>
    new Set(
      t
        .replaceAll('\r\n', '\n')
        .split('\n')
        .filter((l) => l.length > 0)
    );
  const before = toSet(beforeText);
  const after = toSet(afterText);
  const removed = [...before].filter((x) => !after.has(x)).sort();
  const added = [...after].filter((x) => !before.has(x)).sort();
  if (removed.length === 0 && added.length === 0) {
    return res(
      'stored-names',
      'PASS',
      `stored-name lists match (${before.size} entries)`
    );
  }
  return res(
    'stored-names',
    'FAIL',
    `stored-name lists differ (-${removed.length}/+${added.length})`,
    [
      ...removed.slice(0, 25).map((r) => `- ${r}`),
      ...added.slice(0, 25).map((a) => `+ ${a}`),
    ]
  );
}

function parseArgs(argv: readonly string[]): {
  readonly flags: Readonly<Record<string, string>>;
  readonly only: readonly CheckName[];
} {
  const flags: Record<string, string> = {};
  const only: CheckName[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] ?? '';
    const v = argv[i + 1] ?? '';
    if (VALUE_FLAGS.has(a)) {
      flags[a] = v;
      i += 1;
    } else if (a === '--only') {
      for (const n of v.split(',').filter((s) => s.length > 0)) {
        if (!ALL_CHECKS.includes(n as CheckName))
          throw new Error(`Unknown check '${n}'`);
        only.push(n as CheckName);
      }
      i += 1;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  return { flags, only };
}

function runCheck(
  name: CheckName,
  ctx: {
    readonly root: string;
    readonly reg: Registry | null;
    readonly regRel: string | null;
    readonly flags: Readonly<Record<string, string>>;
    readonly explicitOnly: boolean;
  }
): CheckResult {
  const { root, reg, regRel, flags, explicitOnly } = ctx;
  const skip = (msg: string): CheckResult =>
    res(name, explicitOnly ? 'FAIL' : 'SKIP', msg);
  if (name === 'old-references') return checkOldReferences(root, reg, regRel);
  if (name === 'old-dirs-removed') return checkOldDirsRemoved(root);
  if (name === 'manifest-layout') return checkManifestLayout(root);
  if (name === 'context-dirs') return checkContextDirs(root, reg);
  if (name === 'tier-rule' || name === 'games-rule') {
    const { manifests } = scanNewLayoutManifests(root);
    const { tierErrors, gamesErrors } = evaluateTierAndGames(manifests);
    const errs = name === 'tier-rule' ? tierErrors : gamesErrors;
    return res(
      name,
      errs.length === 0 ? 'PASS' : 'FAIL',
      errs.length === 0
        ? `no ${name} violations`
        : `${errs.length} ${name} violations`,
      errs
    );
  }
  if (name === 'git-renames')
    return flags['--base']
      ? checkGitRenames(root, flags['--base'], reg)
      : skip('--base not provided');
  if (name === 'gitignore')
    return flags['--ignore-baseline']
      ? checkGitignoreBaseline(root, flags['--ignore-baseline'], reg)
      : skip('--ignore-baseline not provided');
  return flags['--stored-before'] && flags['--stored-after']
    ? compareStoredNameLists(
        fs.readFileSync(resolve(flags['--stored-before']), 'utf8'),
        fs.readFileSync(resolve(flags['--stored-after']), 'utf8')
      )
    : skip('--stored-before/--stored-after not provided');
}

function main(): void {
  const { flags, only } = parseArgs(process.argv.slice(2));
  const root = flags['--root'] ? resolve(flags['--root']) : findRepoRoot();
  if (flags['--write-ignore-baseline']) {
    const out = flags['--write-ignore-baseline'];
    process.stdout.write(
      `wrote ${writeIgnoreBaseline(root, out)} ignored paths to ${out}\n`
    );
    return;
  }
  const explicitReg = flags['--registry'];
  const found = explicitReg ? null : findRegistryByContent(root);
  const reg = explicitReg
    ? (JSON.parse(fs.readFileSync(resolve(explicitReg), 'utf8')) as Registry)
    : (found?.registry ?? null);
  const regRel = explicitReg
    ? norm(
        resolve(explicitReg).startsWith(`${root}/`)
          ? resolve(explicitReg).slice(root.length + 1)
          : explicitReg
      )
    : (found?.relPath ?? null);

  let failed = false;
  for (const name of only.length > 0 ? only : ALL_CHECKS) {
    const r = runCheck(name, {
      root,
      reg,
      regRel,
      flags,
      explicitOnly: only.length > 0,
    });
    process.stdout.write(`${r.status.padEnd(4)} ${r.name}: ${r.summary}\n`);
    for (const line of r.details) process.stdout.write(`  ${line}\n`);
    if (r.status === 'FAIL') failed = true;
  }
  if (failed) process.exit(1);
}

if (import.meta.main) main();
