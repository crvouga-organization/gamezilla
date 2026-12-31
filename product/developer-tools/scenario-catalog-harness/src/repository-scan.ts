// @io-wall-ok filesystem

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readWorkspaces,
  workspaceCategory,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import * as z from 'zod';
import { REPOSITORY } from './catalog-files';
import type { RepositoryFacts } from './participation';

const SYSTEM = /\bdefine(?:System|Room)\s*[<(]/;
const DEFINING = [
  'platform/testing/test-runtime-shared/',
  'platform/room/room-shared/src/module.ts',
];
const COMMAND = /\bdefineMutation\s*(?:<[^(]*>)?\(\{/;
const COMMAND_NAME = /\bname:\s*'([^']+)'/;
const sources = new Bun.Glob('src/**/*.ts');
const repositoryPackages = () =>
  readWorkspaces(REPOSITORY).filter(
    (workspace) => workspaceTier(workspace) !== 'apps'
  );
const isScenarioPackage = (
  workspace: ReturnType<typeof repositoryPackages>[number]
) =>
  workspaceCategory(workspace) === 'harness' &&
  workspace.manifest['language'] === 'typescript' &&
  existsSync(join(workspace.directory, 'src/targets.ts'));

function systemFiles(): readonly string[] {
  return repositoryPackages()
    .filter((workspace) => !isScenarioPackage(workspace))
    .flatMap(({ directory, path }) =>
      [...sources.scanSync(directory)].map((file) => `${path}/${file}`)
    )
    .filter((path) => !DEFINING.some((start) => path.startsWith(start)))
    .filter((path) => SYSTEM.test(readFileSync(join(REPOSITORY, path), 'utf8')))
    .sort();
}

export function commandsIn(path: string, source: string): readonly string[] {
  return source
    .split(COMMAND)
    .slice(1)
    .map((definition) => {
      const name = COMMAND_NAME.exec(definition)?.[1];
      if (name === undefined)
        throw new Error(`${path} defines a command without a literal name`);
      return name;
    });
}

function productCommands(): readonly string[] {
  return repositoryPackages()
    .filter(
      (workspace) =>
        workspaceCategory(workspace) === 'shared' &&
        workspace.manifest['language'] === 'typescript'
    )
    .flatMap(({ directory, path }) =>
      [...sources.scanSync(directory)].map((file) => `${path}/${file}`)
    )
    .flatMap((path) =>
      commandsIn(path, readFileSync(join(REPOSITORY, path), 'utf8'))
    )
    .sort();
}

function rulesOfGames(): readonly string[] {
  return repositoryPackages()
    .filter(
      (workspace) =>
        workspaceCategory(workspace) === 'shared' &&
        workspace.manifest['language'] === 'typescript' &&
        typeof workspace.manifest['game'] === 'string'
    )
    .map(({ path }) => path)
    .sort();
}

export function repositoryFacts(): RepositoryFacts {
  return {
    rules: rulesOfGames(),
    systems: systemFiles(),
    commands: productCommands(),
    boundaries: repositoryPackages()
      .filter(({ manifest }) => manifest['scenarioBoundary'] === true)
      .map(({ path }) => path)
      .sort(),
    exists: (path) => existsSync(join(REPOSITORY, path)),
  };
}

export function scenarioPackages(): readonly string[] {
  return repositoryPackages()
    .filter(isScenarioPackage)
    .map(({ path }) => path)
    .sort();
}

export const RULE_PROOF = 'tests/proven-rules.test.ts';

export type RuleProof = {
  readonly source: string | null;
  readonly command: string;
};

const MANIFEST = z.object({ scripts: z.object({ test: z.string() }) });

export function ruleProofOf(home: string): RuleProof {
  const file = join(REPOSITORY, home, RULE_PROOF);
  const { scripts } = MANIFEST.parse(
    JSON.parse(readFileSync(join(REPOSITORY, home, 'package.json'), 'utf8'))
  );
  return {
    source: existsSync(file) ? readFileSync(file, 'utf8') : null,
    command: scripts.test,
  };
}
