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
