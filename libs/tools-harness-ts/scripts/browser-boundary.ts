import type { Capability } from './determinism-catalog';
import { fileKind, type PolicyFile, parseMarker } from './determinism-policy';

export const BROWSER_CAPABILITIES: readonly Capability[] = [
  'storage',
  'coordination',
  'lifecycle',
];

export const BROWSER_ADAPTERS = 'pkgs/browser-client-ts/src/';

export const MAX_BROWSER_EXCEPTIONS = 1;

export const BROWSER_EXCEPTIONS: Readonly<Record<string, string>> = {
  'pkgs/layout-stability-shared-ts/src/layout-stability-monitor.ts':
    'runs inside a page it is given and only writes the visibility down as evidence next to a layout shift',
};

const CLIENT_CATEGORIES: ReadonlySet<string | undefined> = new Set([
  'client',
  'isomorphic',
]);

function reachesBrowser({ path, text }: PolicyFile): readonly Capability[] {
  if (fileKind(path) !== 'production') return [];
  const declared = parseMarker(text)?.capabilities ?? [];
  return BROWSER_CAPABILITIES.filter((name) => declared.includes(name));
}

export function browserBoundaryViolations(input: {
  readonly pkg: string;
  readonly category: string | undefined;
  readonly files: readonly PolicyFile[];
  readonly exceptions?: Readonly<Record<string, string>>;
}): readonly string[] {
  const { pkg, category, files, exceptions = BROWSER_EXCEPTIONS } = input;
  if (!CLIENT_CATEGORIES.has(category)) return [];
  const reaching = new Map(
    files.map((file) => [`${pkg}/${file.path}`, reachesBrowser(file)])
  );
  const direct = [...reaching].flatMap(([path, names]) =>
    names.length === 0 ||
    path.startsWith(BROWSER_ADAPTERS) ||
    exceptions[path] !== undefined
      ? []
      : [
          `${path}: reaches the browser's ${names.join(', ')} directly — take the port from @pkgs/browser-root-shared-ts and let an adapter in ${BROWSER_ADAPTERS} touch the browser. The exceptions in libs/tools-harness-ts/scripts/browser-boundary.ts may only shrink.`,
        ]
  );
  const unused = Object.keys(exceptions)
    .filter((path) => path.startsWith(`${pkg}/`))
    .filter((path) => (reaching.get(path) ?? []).length === 0)
    .map(
      (path) =>
        `${path}: no longer reaches the browser directly — delete its exception in libs/tools-harness-ts/scripts/browser-boundary.ts and lower MAX_BROWSER_EXCEPTIONS.`
    );
  return [...direct, ...unused];
}
