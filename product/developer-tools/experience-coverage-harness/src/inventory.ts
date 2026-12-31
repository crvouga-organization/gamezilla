// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { isFeaturePackage } from '@product/ui-quality-shared/component-packages';
import ts from 'typescript';
import { discoverRoutes } from './inventory-routes';
import type { StoryCatalogEntry } from './scoring';

const root = findWorkspaceRoot(import.meta.dir);

function source(
  path: string,
  text = readFileSync(resolve(root, path), 'utf8')
) {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
}

function exportedNames(file: ts.SourceFile): string[] {
  return file.statements.flatMap((node) => {
    if (!ts.isVariableStatement(node) && !ts.isFunctionDeclaration(node))
      return [];
    if (!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
      return [];
    if (ts.isFunctionDeclaration(node))
      return node.name && node.body ? [node.name.text] : [];
    return node.declarationList.declarations.flatMap((declaration) =>
      ts.isIdentifier(declaration.name) && declaration.initializer
        ? [declaration.name.text]
        : []
    );
  });
}

function workspaceSource(specifier: string): string {
  const workspace = workspaces.find(({ name }) =>
    specifier.startsWith(name + '/')
  );
  return workspace === undefined
    ? specifier
    : posix.join(
        workspace.path,
        'src',
        specifier.slice(workspace.name.length + 1)
      );
}

function namedImports(file: ts.SourceFile) {
  const imports = new Map<string, string>();
  for (const node of file.statements.filter(ts.isImportDeclaration)) {
    if (!ts.isStringLiteral(node.moduleSpecifier)) continue;
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    if (clause?.isTypeOnly || !bindings || !ts.isNamedImports(bindings))
      continue;
    const specifier = node.moduleSpecifier.text;
    const path = specifier.startsWith('.')
      ? posix.join(posix.dirname(file.fileName), specifier)
      : workspaceSource(specifier);
    for (const item of bindings.elements) {
      if (!item.isTypeOnly)
        imports.set(
          item.name.text,
          path + '#' + (item.propertyName ?? item.name).text
        );
    }
  }
  return imports;
}

function variables(file: ts.SourceFile) {
  return file.statements
    .filter(ts.isVariableStatement)
    .flatMap((node) => [...node.declarationList.declarations]);
}

function metaInitializer(file: ts.SourceFile) {
  const expression = file.statements.find(ts.isExportAssignment)?.expression;
  const target =
    expression && ts.isIdentifier(expression)
      ? variables(file).find(
          (node) => node.name.getText(file) === expression.text
        )?.initializer
      : expression;
  return target && ts.isSatisfiesExpression(target)
    ? target.expression
    : target;
}

function storyMeta(file: ts.SourceFile) {
  const meta = metaInitializer(file);
  if (!meta || !ts.isObjectLiteralExpression(meta)) return;
  const properties = new Map(
    meta.properties
      .filter(ts.isPropertyAssignment)
      .map((node) => [node.name.getText(file), node.initializer])
  );
  const id = properties.get('id');
  const component = properties.get('component');
  if (
    id &&
    ts.isStringLiteralLike(id) &&
    component &&
    ts.isIdentifier(component)
  )
    return { id: id.text, component: namedImports(file).get(component.text) };
  return;
}

function key(name: string) {
  return name.replaceAll('-', '').toLowerCase();
}

function storyEvidence(
  file: ts.SourceFile,
  entries: readonly StoryCatalogEntry[],
  gaps: string[]
) {
  const meta = storyMeta(file);
  const names = new Map(exportedNames(file).map((name) => [key(name), name]));
  const path = file.fileName;
  if (!meta?.component || !names.size) {
    gaps.push(path + ': expected a CSF component, id and named stories');
    return;
  }
  const ids: string[] = [];
  for (const entry of entries) {
    const prefix = meta.id + '--';
    if (
      !entry.id.startsWith(prefix) ||
      !names.delete(key(entry.id.slice(prefix.length)))
    ) {
      gaps.push(path + ': unexpected indexed story ' + entry.id);
    } else ids.push(entry.id);
  }
  if (names.size)
    gaps.push(
      path + ': missing indexed stories ' + [...names.values()].join(', ')
    );
  if (ids.length) return { ids, component: meta.component };
  return;
}

const workspaces = readWorkspaces(root).filter(
  (workspace) =>
    isFeaturePackage({
      name: workspace.name,
      tier: workspaceTier(workspace),
    }) &&
    workspaceCategory(workspace) === 'client' &&
    workspace.manifest['language'] === 'typescript'
);
const ownerOf = workspaceOwner(workspaces, root);
function storyIndex(stories: readonly StoryCatalogEntry[]) {
  const byPath = new Map<string, StoryCatalogEntry[]>();
  for (const story of stories) {
    if (story.type !== 'story') continue;
    const path = posix.join(
      'product/developer-tools/storybook-harness',
      story.importPath.replaceAll('\\', '/')
    );
    if (ownerOf(path) === undefined) continue;
    const entries = byPath.get(path) ?? [];
    entries.push(story);
    byPath.set(path, entries);
  }
  return byPath;
}

function* productFiles() {
  for (const path of workspaceFiles(workspaces, 'src/**/*.{ts,tsx}')) {
    if (path.endsWith('.example.tsx') || path.includes('/storybook/')) continue;
    const text = readFileSync(resolve(root, path), 'utf8');
    if (path.endsWith('.stories.tsx') || /[A-Z]\w*Screen(?:View)?\b/.test(text))
      yield source(path, text);
  }
}

function nestedScreenExports(
  file: ts.SourceFile
): Map<string, ReadonlySet<string>> {
  const names = exportedNames(file).filter((name) =>
    /^[A-Z]\w*Screen(?:View)?$/.test(name)
  );
  const nested = new Map<string, ReadonlySet<string>>();
  for (const node of file.statements) {
    const name = declarationName(node);
    if (name === undefined || !names.includes(name)) continue;
    const siblings = new Set(
      names.filter(
        (sibling) =>
          sibling !== name &&
          new RegExp(`<${sibling}\\b`).test(node.getText(file))
      )
    );
    if (siblings.size) nested.set(name, siblings);
  }
  return nested;
}

function declarationName(node: ts.Statement): string | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  if (!ts.isVariableStatement(node)) return undefined;
  const declaration = node.declarationList.declarations.find((candidate) =>
    ts.isIdentifier(candidate.name)
  );
  return declaration !== undefined && ts.isIdentifier(declaration.name)
    ? declaration.name.text
    : undefined;
}

export function screenEvidence(
  stories: readonly StoryCatalogEntry[],
  files: Iterable<ts.SourceFile>
) {
  const indexed = storyIndex(stories);
  const screens = new Map<string, string[]>();
  const nestedByFile = new Map<
    string,
    ReadonlyMap<string, ReadonlySet<string>>
  >();
  const reached = new Set<string>();
  const ids = new Set<string>();
  const gaps: string[] = [];
  for (const file of files) {
    const path = file.fileName;
    if (path.endsWith('.stories.tsx')) {
      const evidence = storyEvidence(file, indexed.get(path) ?? [], gaps);
      indexed.delete(path);
      if (!evidence) continue;
      reached.add(evidence.component);
      for (const id of evidence.ids) ids.add(id);
      continue;
    }
    const stripped = path.replace(/\.tsx?$/, '');
    for (const name of exportedNames(file)) {
      if (!/^[A-Z]\w*Screen(?:View)?$/.test(name)) continue;
      screens.set(stripped + '#' + name, [...namedImports(file).values()]);
    }
    nestedByFile.set(stripped, nestedScreenExports(file));
  }
  for (const path of indexed.keys())
    gaps.push(path + ': indexed story source missing');
  includeNestedViews(screens, nestedByFile, reached, gaps);
  const views = resolveScreens(screens, reached, ids, gaps);
  return { ids, views, gaps };
}

function includeNestedViews(
  screens: ReadonlyMap<string, string[]>,
  nestedByFile: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>,
  reached: Set<string>,
  gaps: string[]
) {
  for (const target of reached) {
    if (target.endsWith('ScreenView') && !screens.has(target))
      gaps.push(target + ': indexed screen source missing');
  }
  const worklist = [...reached];
  for (let index = 0; index < worklist.length; index++) {
    const target = worklist[index];
    if (target === undefined) continue;
    for (const child of nestedChildren(target, screens, nestedByFile)) {
      if (!reached.has(child)) {
        reached.add(child);
        worklist.push(child);
      }
    }
  }
}

function nestedChildren(
  target: string,
  screens: ReadonlyMap<string, string[]>,
  nestedByFile: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>
): string[] {
  const children = [...(screens.get(target) ?? [])].filter((child) =>
    screens.has(child)
  );
  const [path, name] = target.split('#');
  const siblings = nestedByFile.get(path ?? '')?.get(name ?? '') ?? [];
  for (const sibling of siblings) {
    const child = `${path ?? ''}#${sibling}`;
    if (screens.has(child)) children.push(child);
  }
  return children;
}

function resolveScreens(
  screens: ReadonlyMap<string, string[]>,
  reached: Set<string>,
  ids: ReadonlySet<string>,
  gaps: string[]
) {
  const views = new Set<string>();
  for (const [target, imports] of screens) {
    const name = target.split('#')[1] ?? '';
    if (reached.has(target)) views.add(name);
    else if (
      target.endsWith('ScreenView') ||
      !wiredScreen(target, imports, reached, ids)
    )
      gaps.push(target + ': no indexed story renders this screen');
  }
  if (!screens.size)
    gaps.push('No product screens discovered in client workspaces');
  return views;
}

function wiredScreen(
  target: string,
  imports: string[],
  reached: ReadonlySet<string>,
  ids: ReadonlySet<string>
) {
  if (
    reached.has(target + 'View') ||
    imports.some((item) => item.endsWith('ScreenView') && reached.has(item))
  )
    return true;
  const name = target.split('#')[1] ?? '';
  if (name === 'GameClassroomScreen')
    return ids.has('screens-game-home-how-to-play--first-move');
  const child: Record<string, string> = {
    MultiplayerScreen: 'MatchmakingScreenView',
    PlayBotsScreen: 'PlayBotsScreenView',
    PlayFriendScreen: 'PlayFriendScreenView',
    SpaceDetailScreen: 'SpaceHomeScreenView',
  };
  return [...reached].some((item) => item.endsWith('#' + child[name]));
}

const boards: Readonly<Record<string, readonly [string, string]>> = {
  chessGame: ['chess', 'chess-board--opening'],
  connectFourGame: ['connect-four', 'connect-four-board--opening'],
  battleshipGame: ['battleship', 'battleship-board--opening'],
  numberlinkGame: ['numberlink', 'numberlink-puzzle--fresh'],
  sokobanGame: ['sokoban', 'sokoban-puzzle--fresh'],
  quoridorGame: ['quoridor', 'quoridor-classic--opening'],
  quoridorFourGame: ['quoridor-four', 'quoridor-four--opening'],
  quoridorHillGame: ['quoridor-hill', 'quoridor-hill--opening'],
  wordTilesGame: ['word-tiles', 'word-tiles-board--two-player-match'],
  wordTiles3Game: ['word-tiles-3', 'word-tiles-board--three-player-match'],
  wordTiles4Game: ['word-tiles-4', 'word-tiles-board--four-player-match'],
  heartsGame: ['hearts', 'hearts-board--passing'],
  pongGame: ['pong', 'pong-stage--countdown'],
  lightCyclesDuel: ['light-cycles', 'light-cycles-stage-motion--duel'],
  lightCyclesTrio: ['light-cycles-3', 'light-cycles-stage-motion--trio'],
  lightCyclesQuad: ['light-cycles-4', 'light-cycles-stage-motion--quad'],
};

function registrationArray(path: string, registry: string) {
  const file = source(path);
  const declared = variables(file).find(
    (node) => node.name.getText(file) === registry
  )?.initializer;
  const typed =
    declared && ts.isSatisfiesExpression(declared)
      ? declared.expression
      : declared;
  const array = typed && ts.isAsExpression(typed) ? typed.expression : typed;
  if (!array || !ts.isArrayLiteralExpression(array) || !array.elements.length)
    throw new Error(path + ': expected nonempty ' + registry);
  return array.elements;
}

function registrations(path: string, registry: string) {
  const names = new Set<string>();
  for (const node of registrationArray(path, registry)) {
    if (!ts.isIdentifier(node))
      throw new Error(path + ': unsupported registration ' + node.getText());
    const name = node.text.replace(/(Shared|Client)$/, '');
    if (names.has(name))
      throw new Error(path + ': duplicate registration ' + name);
    names.add(name);
  }
  return names;
}

function discoverGames(ids: ReadonlySet<string>, gaps: string[]) {
  const shared = registrations(
    'product/game-catalog/game-plugins-shared/src/game-plugins.ts',
    'GAME_DEFINITIONS'
  );
  const clients = registrations(
    'product/game-catalog/game-plugins-client/src/game-plugins.client.ts',
    'GAME_CLIENT_DEFINITIONS'
  );
  const games: string[] = [];
  for (const key of new Set([...shared, ...clients])) {
    const board = boards[key];
    if (!shared.has(key) || !clients.has(key))
      gaps.push(key + ': shared and client game registrations disagree');
    if (!board) {
      gaps.push(key + ': register a representative game story');
      continue;
    }
    games.push(board[0]);
    const story = 'screens-games-' + board[1];
    if (!ids.has(story)) gaps.push(board[0] + ': missing game story ' + story);
  }
  return games.sort();
}

export function inventory(stories: readonly StoryCatalogEntry[]) {
  const { ids, views, gaps } = screenEvidence(stories, productFiles());
  const games = discoverGames(ids, gaps);
  const { routes, exclusions } = discoverRoutes(root, views, gaps);
  return { games, routes, gaps: gaps.sort(), exclusions };
}
