// @io-wall-ok filesystem

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';
import { jsonRecordField } from './json-fields';
import { readWorkspaceModel, type WorkspaceModel } from './workspace-model';

const RESET = 'platform/std/ts-reset-shared/src/ts-reset.ts';
const DECLARATION_FILE = /\.d\.[cm]?ts$/;
const GLOBAL_DECLARATION = /^declare (?:global|module)\b/m;
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

export type TypeProgram = {
  readonly packages: readonly string[];
  readonly files: readonly string[];
};

function memoize<T>(read: (key: string) => T): (key: string) => T {
  const known = new Map<string, T>();
  return (key) => {
    const hit = known.get(key);
    if (hit !== undefined) return hit;
    const value = read(key);
    known.set(key, value);
    return value;
  };
}

function rootFileReader(root: string) {
  const bases = new Map<string, ts.ExtendedConfigCacheEntry>();
  return (directory: string): readonly string[] => {
    const path = join(root, directory, 'tsconfig.tc.json');
    const { config, error } = ts.readConfigFile(path, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(
      config,
      ts.sys,
      dirname(path),
      undefined,
      path,
      undefined,
      undefined,
      bases
    );
    const [problem] = error === undefined ? parsed.errors : [error];
    if (problem !== undefined)
      throw new Error(
        `${directory}: ${ts.flattenDiagnosticMessageText(problem.messageText, '\n')}`
      );
    return parsed.fileNames.map((file) => slashPath(relative(root, file)));
  };
}

function referencedDeclarations(
  file: string,
  root: string,
  model: WorkspaceModel
): string[] {
  if (!DECLARATION_FILE.test(file)) return [];
  const text = readFileSync(join(root, file), 'utf8');
  return ts
    .preProcessFile(text)
    .typeReferenceDirectives.flatMap(({ fileName }) => {
      const [, name, entry] = /^(@[^/]+\/[^/]+)\/(.+)$/.exec(fileName) ?? [];
      const directory = model.byName.get(name ?? '')?.dir;
      if (directory === undefined || entry === undefined) return [];
      return [`${directory}/src/${entry}.d.ts`];
    });
}

function dependencyReader(root: string, model: WorkspaceModel) {
  const direct = memoize((directory: string): readonly string[] => {
    const path = join(root, directory, 'package.json');
    if (!existsSync(path)) return [];
    const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return DEPENDENCY_FIELDS.flatMap((field) =>
      Object.keys(jsonRecordField(manifest, field) ?? {})
    ).flatMap((name) => model.byName.get(name)?.dir ?? []);
  });
  return (directory: string): ReadonlySet<string> => {
    const reached = new Set(direct(directory));
    for (const next of reached)
      for (const dependency of direct(next)) reached.add(dependency);
    return reached;
  };
}

export function typePrograms(
  packages: readonly string[],
  edited: readonly string[],
  root: string
): readonly TypeProgram[] {
  const model = readWorkspaceModel(root);
  const rootFiles = rootFileReader(root);
  const references = memoize((file) =>
    referencedDeclarations(file, root, model)
  );
  const visible = memoize((directory) => {
    const files = rootFiles(directory);
    return new Set([...files, ...files.flatMap(references)]);
  });
  const declares = (file: string) =>
    DECLARATION_FILE.test(file) ||
    GLOBAL_DECLARATION.test(readFileSync(join(root, file), 'utf8'));
  const declared = new Map(
    edited
      .filter((name) => existsSync(join(root, name, 'tsconfig.tc.json')))
      .map((name) => [name, [...visible(name)].filter(declares)])
  );
  const reachedBy = dependencyReader(root, model);
  const programs = new Map<
    string,
    { packages: string[]; files: Set<string> }
  >();
  for (const directory of packages) {
    const own = visible(directory);
    const reached = reachedBy(directory);
    const relevant = [...declared].flatMap(([name, files]) =>
      reached.has(name) ? files : []
    );
    const hidden = [...new Set([RESET, ...relevant])]
      .filter((file) => !own.has(file))
      .sort()
      .join('\n');
    const program = programs.get(hidden) ?? { packages: [], files: new Set() };
    program.packages.push(directory);
    for (const file of rootFiles(directory)) program.files.add(file);
    programs.set(hidden, program);
  }
  return [...programs]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, { packages: members, files }]) => ({
      packages: members,
      files: [...files].sort(),
    }));
}
