import { posix } from 'node:path';
import { type PathConditions, resolveExports } from 'resolve-pkg-maps';
import { sourceImports } from './source-imports';

type File = { readonly path: string; readonly text: string };

export type WorkspaceExports = { readonly exports?: PathConditions | null };

function privateNamedImport(
  spec: string,
  workspace: ReadonlyMap<string, WorkspaceExports>
): boolean {
  const [scope, name, ...path] = spec.split('/');
  const manifest = workspace.get(`${scope}/${name}`);
  if (!manifest) return false;
  const exports = manifest.exports;
  if (
    exports == null ||
    path.some((part) => /^(?:\.{1,2}|node_modules)$/i.test(part))
  )
    return true;
  const subpath = path.join('/');
  return ![
    ['types', 'browser', 'import'],
    ['bun', 'node', 'import'],
    ['node', 'require'],
    [],
  ].some((conditions) => {
    try {
      return resolveExports(exports, subpath, conditions).length > 0;
    } catch {
      return false;
    }
  });
}

type ImportScan = {
  readonly dir: string;
  readonly owner: (path: string) => { name: string } | undefined;
  readonly workspace: ReadonlyMap<string, WorkspaceExports>;
  readonly named: Map<string, boolean>;
  readonly violations: Set<string>;
};

function isOwnScope(specifier: string, scan: ImportScan): boolean {
  const name = scan.owner(scan.dir)?.name;
  return (
    name !== undefined &&
    (specifier === name || specifier.startsWith(name + '/'))
  );
}

function isPrivateImport(scan: ImportScan, specifier: string): boolean {
  if (!scan.named.has(specifier))
    scan.named.set(specifier, privateNamedImport(specifier, scan.workspace));
  return scan.named.get(specifier) === true;
}

function checkNamedImport(
  scan: ImportScan,
  file: File,
  specifier: string
): void {
  if (!specifier.startsWith('@') || isOwnScope(specifier, scan)) return;
  if (!isPrivateImport(scan, specifier)) return;
  scan.violations.add(
    `${file.path}: ${specifier} is private; import a declared package export`
  );
}

function checkRelativeImport(
  scan: ImportScan,
  file: File,
  specifier: string
): void {
  const target = posix.join(scan.dir, posix.dirname(file.path), specifier);
  const installed = /(?:^|\/)node_modules\/(@[^/]+\/[^/]+)/.exec(target)?.[1];
  const owner = installed ?? scan.owner(target)?.name;
  if (
    !owner ||
    owner === scan.owner(scan.dir)?.name ||
    !scan.workspace.has(owner)
  )
    return;
  scan.violations.add(
    `${file.path}: ${specifier} reaches into ${owner}; import a declared package export`
  );
}

export function privatePackageImports(options: {
  readonly dir: string;
  readonly owner: (path: string) => { name: string } | undefined;
  readonly files: readonly File[];
  readonly workspace: ReadonlyMap<string, WorkspaceExports>;
}): readonly string[] {
  const scan: ImportScan = {
    dir: options.dir,
    owner: options.owner,
    workspace: options.workspace,
    named: new Map<string, boolean>(),
    violations: new Set<string>(),
  };
  for (const file of options.files) {
    if (!/\.\.\/|@|\\/.test(file.text)) continue;
    for (const { specifier } of sourceImports(file.text, file.path)) {
      if (specifier.startsWith('.')) checkRelativeImport(scan, file, specifier);
      else checkNamedImport(scan, file, specifier);
    }
  }
  return [...scan.violations];
}
