import {
  contextSpecAt,
  replaceSpecFolders,
  specKey,
} from '@platform/conformance-shared/spec-paths';

const STORED_CONTEXT_IDS: Readonly<Record<string, string>> = {
  'app-shell': 'runtime',
  db: 'db-indexes',
  play: 'games',
};

export function storedContextId(context: string): string {
  return Object.hasOwn(STORED_CONTEXT_IDS, context)
    ? (STORED_CONTEXT_IDS[context] ?? context)
    : context;
}

export function storedSpecAt(
  path: string
): { readonly context: string; readonly file: string } | null {
  const spec = contextSpecAt(path);
  return spec === null
    ? null
    : { context: storedContextId(spec.context), file: spec.file };
}

export function storedSpecKey(path: string): string {
  const [context = '', ...file] = specKey(path).split('/');
  return [storedContextId(context), ...file].join('/');
}

export function withStoredContextIds(path: string): string {
  return replaceSpecFolders(path, storedContextId);
}
