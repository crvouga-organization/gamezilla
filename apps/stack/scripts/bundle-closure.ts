export type BundleFile = {
  readonly path: string;
  readonly bytes: number;
  readonly imports?: readonly string[];
  readonly actorBoot?: string | undefined;
  readonly preloads?: Readonly<Record<string, readonly string[]>>;
};

export function stagedDocumentPaths(
  html: string,
  name: string
): readonly string[] {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/\sname\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] !== name) continue;
    const content = /\scontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? '';
    return content
      .split(/[,\s]+/)
      .filter(Boolean)
      .map((path) => path.replace(/^\//, ''));
  }
  return [];
}

const CHUNK_NAMES = /<script type="importmap"[^>]*>([^<]*)<\/script>/;

export function builtChunkNames(html: string): ReadonlyMap<string, string> {
  const source = CHUNK_NAMES.exec(html)?.[1];
  if (source === undefined) return new Map();
  const parsed: unknown = JSON.parse(source);
  const imports: unknown =
    typeof parsed === 'object' && parsed !== null
      ? Reflect.get(parsed, 'imports')
      : undefined;
  if (typeof imports !== 'object' || imports === null)
    throw new Error('The page lists no chunk names');
  return new Map(
    Object.entries(imports).map(([name, path]) => [
      name.replace(/^\//, ''),
      String(path).replace(/^\//, ''),
    ])
  );
}

export function withBuiltNames(
  file: BundleFile,
  names: ReadonlyMap<string, string>
): BundleFile {
  const built = (path: string): string => names.get(path) ?? path;
  return {
    ...file,
    ...(file.imports === undefined ? {} : { imports: file.imports.map(built) }),
    ...(file.preloads === undefined
      ? {}
      : {
          preloads: Object.fromEntries(
            Object.entries(file.preloads).map(([entry, paths]) => [
              built(entry),
              paths.map(built),
            ])
          ),
        }),
  };
}

export function missingChunks(files: readonly BundleFile[]): readonly string[] {
  const written = new Set(files.map((file) => file.path));
  return files.flatMap((file) =>
    [...(file.imports ?? []), ...Object.values(file.preloads ?? {}).flat()]
      .filter((path) => !written.has(path))
      .map(
        (path) => `${file.path} loads ${path}, which the build did not write`
      )
  );
}

export function reachablePaths(
  files: readonly BundleFile[],
  seeds: readonly string[]
): ReadonlySet<string> {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const reached = new Set<string>();
  let layer = [...seeds];
  for (let depth = 0; depth <= files.length && layer.length > 0; depth++) {
    const fresh = [...new Set(layer)].filter((path) => !reached.has(path));
    for (const path of fresh) reached.add(path);
    layer = fresh.flatMap((path) => byPath.get(path)?.imports ?? []);
  }
  return reached;
}
