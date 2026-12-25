import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import {
  assertCompleteCostExceptions,
  assertGameCostContracts,
  defaultGameCostContract,
  FORBIDDEN_GAME_PLUGIN_IMPORTS,
  GAME_COST_PROFILE,
  type GameCostException,
  HIDDEN_INFORMATION_COST_EXCEPTIONS,
  hasHiddenGameState,
} from '@product/game-plugins-shared/game-cost-contract';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { defineGame } from '@product/game-session-shared/game-definition';
import ts from 'typescript';

const ROOT = findWorkspaceRoot(import.meta.dirname);
const MAX_WALK_ENTRIES = 10_000;
const MAX_AST_NODES = 100_000;
const AMBIENT_NETWORK_GLOBALS: ReadonlySet<string> = new Set([
  'fetch',
  'WebSocket',
  'XMLHttpRequest',
  'EventSource',
  'WebTransport',
]);

type GamePackageManifest = {
  readonly name: string;
  readonly game?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringMap(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

function readGameManifest(pkgDir: string): GamePackageManifest | null {
  const manifestPath = join(pkgDir, 'package.json');
  if (!existsSync(manifestPath)) return null;
  const raw: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!isRecord(raw) || typeof raw['name'] !== 'string') return null;
  const game = typeof raw['game'] === 'string' ? raw['game'] : undefined;
  const dependencies = stringMap(raw['dependencies']);
  const devDependencies = stringMap(raw['devDependencies']);
  const peerDependencies = stringMap(raw['peerDependencies']);
  return {
    name: raw['name'],
    ...(game === undefined ? {} : { game }),
    ...(dependencies === undefined ? {} : { dependencies }),
    ...(devDependencies === undefined ? {} : { devDependencies }),
    ...(peerDependencies === undefined ? {} : { peerDependencies }),
  };
}

function discoverGameSharedPackages(): readonly {
  readonly dir: string;
  readonly manifest: GamePackageManifest;
}[] {
  const packages: { dir: string; manifest: GamePackageManifest }[] = [];
  for (const workspace of readWorkspaces(ROOT)) {
    if (
      workspaceTier(workspace) !== 'product' ||
      workspaceCategory(workspace) !== 'shared' ||
      workspace.manifest['language'] !== 'typescript'
    )
      continue;
    const dir = workspace.directory;
    const manifest = readGameManifest(dir);
    if (manifest?.game !== undefined) packages.push({ dir, manifest });
  }
  return packages.sort((a, b) =>
    a.manifest.name.localeCompare(b.manifest.name)
  );
}

function listSourceFiles(rootDir: string): readonly string[] {
  if (!existsSync(rootDir)) return [];
  const files: string[] = [];
  const pending: string[] = [rootDir];
  for (let steps = 0; steps < MAX_WALK_ENTRIES && pending.length > 0; steps++) {
    const current = pending.pop();
    if (current === undefined) break;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) pending.push(fullPath);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
        files.push(fullPath);
    }
  }
  return files;
}

function matchesForbiddenImport(specifier: string): string | null {
  for (const forbidden of FORBIDDEN_GAME_PLUGIN_IMPORTS) {
    if (specifier === forbidden || specifier.startsWith(`${forbidden}/`))
      return forbidden;
  }
  return null;
}

function forbiddenCallInNode(node: ts.Node): string | null {
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return null;
  const expr = node.expression;
  if (ts.isIdentifier(expr) && AMBIENT_NETWORK_GLOBALS.has(expr.text))
    return expr.text;
  if (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    (expr.expression.text === 'globalThis' ||
      expr.expression.text === 'window') &&
    AMBIENT_NETWORK_GLOBALS.has(expr.name.text)
  )
    return `${expr.expression.text}.${expr.name.text}`;
  return null;
}

function scanSourceViolations(filePath: string): readonly string[] {
  const text = readFileSync(filePath, 'utf8');
  const violations: string[] = [];
  for (const { fileName } of ts.preProcessFile(text, true, true)
    .importedFiles) {
    const matched = matchesForbiddenImport(fileName);
    if (matched !== null)
      violations.push(
        `${filePath}: forbidden import "${fileName}" (${matched})`
      );
  }
  const sourceFile = ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const stack: ts.Node[] = [sourceFile];
  for (let steps = 0; steps < MAX_AST_NODES && stack.length > 0; steps++) {
    const node = stack.pop();
    if (node === undefined) break;
    const call = forbiddenCallInNode(node);
    if (call !== null)
      violations.push(`${filePath}: forbidden outbound network call "${call}"`);
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return violations;
}

function scanManifestViolations(
  pkgDir: string,
  manifest: GamePackageManifest
): readonly string[] {
  const violations: string[] = [];
  const hasOfflineScripts = listSourceFiles(join(pkgDir, 'scripts')).length > 0;
  const sections = [
    manifest.dependencies,
    manifest.devDependencies,
    manifest.peerDependencies,
  ];
  for (const section of sections) {
    for (const dep of Object.keys(section ?? {})) {
      const matched = matchesForbiddenImport(dep);
      if (matched === null) continue;
      if (matched === '@platform/http-client-shared' && hasOfflineScripts)
        continue;
      violations.push(
        `${manifest.name}/package.json: forbidden dependency "${dep}" (${matched})`
      );
    }
  }
  return violations;
}

function syntheticPublicGame(id: string) {
  return defineGame({
    rules: {
      id,
      initial: () => 'start',
      recognizes: (position) => position === 'start' || position === 'done',
      play: (position, action, history) =>
        position === 'start' && action === 'finish'
          ? {
              position: 'done',
              history: `${history} ${action}`.trim(),
              turn: 'black',
              label: 'finish',
              winner: 'white',
              reason: 'completed',
            }
          : null,
      replay: (_actions, ply) => (ply === 0 ? 'start' : 'done'),
      legal: (position) => (position === 'start' ? ['finish'] : []),
      canWin: () => true,
      moves: () => [],
    },
    capabilities: { 'vs-human': { localPlayers: true } },
    turnAutomation: {
      choose: (position) => (position === 'start' ? 'finish' : null),
      perform: async () => undefined,
    },
  });
}

describe('game cost contract: inherited zero-cost budgets', () => {
  test('every registered game plugin inherits zero-cost budgets or has a validated hidden-state exception', () => {
    const profiles = assertGameCostContracts(GAME_DEFINITIONS);
    assertCompleteCostExceptions(GAME_DEFINITIONS);
    expect(profiles).toHaveLength(GAME_DEFINITIONS.length);
    for (const [index, plugin] of GAME_DEFINITIONS.entries()) {
      const profile = profiles[index];
      expect(profile).toBeDefined();
      expect(profile?.gameId).toBe(plugin.id);
      expect(profile?.budget.localMoveMaxWorkerInvocations).toBe(0);
      expect(profile?.budget.localMoveMaxPlanetScaleQueries).toBe(0);
      expect(profile?.budget.localMoveMaxNetworkMessages).toBe(0);
      if (hasHiddenGameState(plugin)) {
        expect(profile?.classification).toBe('hidden-state-exception');
        expect(profile?.exception?.reason.length).toBeGreaterThanOrEqual(16);
        expect(profile?.exception?.owner.length).toBeGreaterThan(0);
        expect(profile?.exception?.reviewBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(
          profile?.budget.liveMultiplayerMoveMaxPlanetScaleQueries
        ).toBeGreaterThan(0);
      } else {
        expect(profile?.classification).toBe('zero-cost-default');
        expect(profile?.budget).toEqual(GAME_COST_PROFILE);
        expect(profile?.exception).toBeNull();
      }
    }
  });

  test('every hidden-state exception names a real registered hidden-information game', () => {
    const byId = new Map(
      GAME_DEFINITIONS.map((plugin) => [plugin.id, plugin] as const)
    );
    expect(HIDDEN_INFORMATION_COST_EXCEPTIONS.length).toBeGreaterThan(0);
    for (const exception of HIDDEN_INFORMATION_COST_EXCEPTIONS) {
      const plugin = byId.get(exception.gameId);
      expect(plugin).toBeDefined();
      expect(plugin !== undefined && hasHiddenGameState(plugin)).toBe(true);
    }
  });

  test('any newly added game automatically inherits the zero-cost profile with zero boilerplate', () => {
    const futureGame = syntheticPublicGame('future-board');
    expect(defaultGameCostContract(futureGame)).toEqual({
      gameId: 'future-board',
      classification: 'zero-cost-default',
      budget: GAME_COST_PROFILE,
      exception: null,
    });
  });

  test('a public-board game masquerading under a hidden-state exception id is rejected', () => {
    const firstException = HIDDEN_INFORMATION_COST_EXCEPTIONS[0];
    expect(firstException).toBeDefined();
    if (firstException === undefined) return;
    const spoofed = syntheticPublicGame(firstException.gameId);
    expect(() => defaultGameCostContract(spoofed)).toThrow(
      'claims a hidden-state exception without private setup or hands'
    );
  });
});

describe('game cost contract: exception validation', () => {
  test('hidden-state exception metadata, budget, duplicate, and stale checks reject invalid entries', () => {
    const hiddenGame = GAME_DEFINITIONS.find(hasHiddenGameState);
    expect(hiddenGame).toBeDefined();
    if (hiddenGame === undefined) return;
    const valid: GameCostException = {
      gameId: hiddenGame.id,
      reason: 'Private state persistence pending sealing migration.',
      owner: 'game-platform',
      budget: {
        ...GAME_COST_PROFILE,
        liveMultiplayerMoveMaxPlanetScaleQueries: 2,
      },
      reviewBy: '2026-09-30',
    };

    expect(() =>
      defaultGameCostContract(hiddenGame, [{ ...valid, reason: 'too short' }])
    ).toThrow('must state a concrete reason');
    expect(() =>
      defaultGameCostContract(hiddenGame, [{ ...valid, owner: '   ' }])
    ).toThrow('must name an owner');
    expect(() =>
      defaultGameCostContract(hiddenGame, [
        { ...valid, reviewBy: '2026/09/30' },
      ])
    ).toThrow('must set reviewBy as YYYY-MM-DD');
    expect(() =>
      defaultGameCostContract(hiddenGame, [
        {
          ...valid,
          budget: { ...valid.budget, localMoveMaxWorkerInvocations: 1 },
        },
      ])
    ).toThrow('must keep zero local-move cost');
    expect(() =>
      defaultGameCostContract(hiddenGame, [
        {
          ...valid,
          budget: {
            ...valid.budget,
            liveMultiplayerMoveMaxPlanetScaleQueries: 0,
          },
        },
      ])
    ).toThrow('liveMultiplayerMoveMaxPlanetScaleQueries must be 1..2');
    expect(() =>
      assertCompleteCostExceptions([hiddenGame], [valid, valid])
    ).toThrow('duplicate gameId in HIDDEN_INFORMATION_COST_EXCEPTIONS');
    expect(() => assertCompleteCostExceptions([], [valid])).toThrow(
      `stale hidden-state exception for unregistered game "${hiddenGame.id}"`
    );
  });
});

describe('game cost contract: infrastructure capability boundaries', () => {
  test('no game-shared plugin package imports server databases, Cloudflare Workers, or outbound HTTP clients', () => {
    const gameSharedPackages = discoverGameSharedPackages();
    expect(gameSharedPackages.length).toBeGreaterThanOrEqual(10);
    const violations: string[] = [];
    for (const pkg of gameSharedPackages) {
      violations.push(...scanManifestViolations(pkg.dir, pkg.manifest));
      for (const filePath of listSourceFiles(join(pkg.dir, 'src'))) {
        violations.push(...scanSourceViolations(filePath));
      }
    }
    expect(violations).toEqual([]);
  });
});
