// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import ts from 'typescript';

function source(root: string, path: string) {
  return ts.createSourceFile(
    path,
    readFileSync(resolve(root, path), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
}

type Paths = ReadonlyMap<string, string>;

function routeConstant(value: ts.Expression, constants: Paths): string {
  const path = constants.get(value.getText());
  if (!path)
    throw new Error(
      value.getSourceFile().fileName + ': unresolved route ' + value.getText()
    );
  return path;
}

function routePath(value: ts.Expression, constants: Paths): string {
  if (ts.isStringLiteralLike(value)) return value.text;
  if (ts.isTemplateExpression(value)) {
    let path = value.head.text;
    for (const span of value.templateSpans)
      path += routeConstant(span.expression, constants) + span.literal.text;
    return path;
  }
  return routeConstant(value, constants);
}

function nodes(file: ts.SourceFile) {
  const all: ts.Node[] = [file];
  for (const node of all)
    ts.forEachChild(node, (child) => {
      all.push(child);
    });
  return all;
}

function routeConstants(root: string) {
  const paths = new Map<string, string>();
  for (const path of [
    'product/observatory/observatory-shared/src/observatory-routes.ts',
    'product/play/game-matchmaking-shared/src/multiplayer-link.ts',
    'product/play/game-puzzle-daily-shared/src/daily-puzzle-link.ts',
    'product/play/game-puzzle-shared/src/puzzle-link.ts',
    'product/app-shell/app-root-client/src/route-table.ts',
  ]) {
    const file = source(root, path);
    const declarations = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations]);
    for (const item of declarations) {
      if (item.initializer && /_(PATH|ROUTE)$/.test(item.name.getText()))
        paths.set(item.name.getText(), routePath(item.initializer, paths));
    }
  }
  paths.set('options.path', cataloguePath(root, paths));
  return paths;
}

function cataloguePath(root: string, paths: Paths) {
  const runtime = source(
    root,
    'product/app-shell/app-shell-client/src/app-sub-clients.ts'
  );
  for (const node of nodes(runtime)) {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText() === 'path' &&
      ts.isCallExpression(node.parent.parent) &&
      node.parent.parent.expression.getText() ===
        'createDeferredPuzzleCatalogueClient'
    )
      return routePath(node.initializer, paths);
  }
  throw new Error('Missing puzzle catalogue route');
}

const aliases: Readonly<Record<string, string>> = {
  MoreScreen: 'SettingsScreen',
  MorePerformanceScreen: 'PerformanceSettingsScreen',
  MoreAboutScreen: 'AboutScreen',
  PrivacyPolicyScreen: 'LegalScreen',
  TermsOfServiceScreen: 'LegalScreen',
  MoreSyncScreen: 'SyncScreen',
  MoreTroubleshootingScreen: 'ConnectionScreen',
  MoreClientConfigScreen: 'ClientConfigScreen',
  AccountDeviceScreen: 'AccountDeviceDetailScreen',
  SpaceScreen: 'SpaceHomeScreen',
  ProfileAvatarScreen: 'AvatarEditorScreen',
  ProfileFriendsScreen: 'FriendsListScreen',
  Route: 'MultiplayerLinkScreen',
  Screen: 'PuzzleLinkScreen',
  DailyPuzzleLinkScreen: 'PuzzleLinkScreen',
};

function routeView(component: ts.Expression) {
  const text = component.getText();
  if (text.includes('loadDeferredCatalogueGamesDefault'))
    return 'CatalogueGamesScreenView';
  if (text.includes('loadDeferredCatalogueLoadDefault'))
    return 'CatalogueLoadScreenView';
  const screen = aliases[text] ?? /\b[A-Z]\w*Screen\b/.exec(text)?.[0];
  return screen && screen + 'View';
}

function property(node: ts.ObjectLiteralExpression, key: string) {
  return node.properties
    .filter(ts.isPropertyAssignment)
    .find((p) => p.name.getText() === key)?.initializer;
}

function route(node: ts.Node) {
  if (ts.isCallExpression(node) && node.expression.getText() === 'screenRoute')
    return { path: node.arguments[1], component: node.arguments[2] };
  if (!ts.isObjectLiteralExpression(node)) return;
  const path = property(node, 'path');
  if (path) return { path, component: property(node, 'component') };
  return;
}

function* routeEntries(root: string, constants: Paths) {
  const workspaces = readWorkspaces(root).filter(
    (workspace) =>
      workspaceTier(workspace) === 'product' &&
      workspaceCategory(workspace) === 'client' &&
      workspace.manifest['language'] === 'typescript'
  );
  for (const file of workspaceFiles(
    workspaces,
    'src/{sub-client,spaces-client-factory,route-table,*-link-client,deferred-catalogue-client}.ts{,x}'
  )) {
    for (const node of nodes(source(root, file))) {
      const entry = route(node);
      if (!entry) continue;
      if (!entry.path || !entry.component)
        throw new Error(file + ': invalid route ' + node.getText());
      const path = routePath(entry.path, constants);
      if (!path.startsWith('/'))
        throw new Error(file + ': invalid route ' + path);
      const dev =
        ts.isVariableDeclaration(node.parent.parent) &&
        node.parent.parent.name.getText() === 'DEV_SHELL_ROUTE_TABLE';
      yield { file, path, dev, component: entry.component };
    }
  }
}

function redirect(component: ts.Expression, constants: Paths) {
  if (
    !ts.isCallExpression(component) ||
    component.expression.getText() !== 'redirectTo'
  )
    return;
  const target = component.arguments[0];
  if (!target) throw new Error('Missing redirect target');
  return routePath(target, constants);
}

export function discoverRoutes(
  root: string,
  views: ReadonlySet<string>,
  gaps: string[]
) {
  const constants = routeConstants(root);
  const routes = new Set<string>();
  const exclusions: string[] = [];
  for (const { file, path, dev, component } of routeEntries(root, constants)) {
    if (routes.has(path)) throw new Error(file + ': duplicate route ' + path);
    if (dev) {
      exclusions.push(
        path + ' is available only with the developer inspector enabled'
      );
      continue;
    }
    routes.add(path);
    const target = redirect(component, constants);
    if (target) {
      exclusions.push(
        path + ' redirects to ' + target + ' without a separate screen'
      );
      continue;
    }
    const view = routeView(component);
    if (!view || !views.has(view))
      gaps.push(file + ': no registered screen for ' + path);
  }
  const fallback = constants.get('NOT_FOUND_ROUTE_PATH');
  if (!fallback || !routes.has('/'))
    throw new Error('Missing home or catch-all route');
  routes.add(fallback);
  if (!views.has('NotFoundScreenView'))
    gaps.push(fallback + ': missing not-found story');
  return { routes: [...routes].sort(), exclusions: exclusions.sort() };
}
