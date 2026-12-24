// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPOSITORY } from './catalog-files';
import type { RepositoryFacts } from './participation';

const SYSTEM = /\bdefine(?:System|Room)\s*[<(]/;
const DEFINING = [
  'platform/testing/test-runtime-shared/',
  'platform/room/room-shared/src/module.ts',
];
const COMMAND = /\bdefineMutation\s*(?:<[^(]*>)?\(\{/;
const COMMAND_NAME = /\bname:\s*'([^']+)'/;
const SCENARIOS = /^libs\/[^/]+-scenarios-harness-ts\//;
const BOUNDARY = /^.+-root-shared-ts$/;

function systemFiles(): readonly string[] {
  return [...new Bun.Glob('{libs,pkgs}/*/src/**/*.ts').scanSync(REPOSITORY)]
    .filter(
      (path) =>
        !DEFINING.some((start) => path.startsWith(start)) &&
        !SCENARIOS.test(path)
    )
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
  return [
    ...new Bun.Glob('{libs,pkgs}/*-shared-ts/src/**/*.ts').scanSync(REPOSITORY),
  ]
    .flatMap((path) =>
      commandsIn(path, readFileSync(join(REPOSITORY, path), 'utf8'))
    )
    .sort();
}

function rulesOfGames(): readonly string[] {
  return [
    ...new Bun.Glob('{libs,pkgs}/*-shared-ts/package.json').scanSync(
      REPOSITORY
    ),
  ]
    .filter((path) => {
      const manifest: unknown = JSON.parse(
        readFileSync(join(REPOSITORY, path), 'utf8')
      );
      return (
        typeof manifest === 'object' && manifest !== null && 'game' in manifest
      );
    })
    .map(dirname)
    .sort();
}

export function repositoryFacts(): RepositoryFacts {
  return {
    rules: rulesOfGames(),
    systems: systemFiles(),
    commands: productCommands(),
    boundaries: readdirSync(join(REPOSITORY, 'pkgs'))
      .filter((name) => BOUNDARY.test(name))
      .map((name) => `pkgs/${name}`)
      .sort(),
    exists: (path) => existsSync(join(REPOSITORY, path)),
  };
}

export function scenarioPackages(): readonly string[] {
  return readdirSync(join(REPOSITORY, 'libs'))
    .filter((name) => name.endsWith('-scenarios-harness-ts'))
    .filter((name) =>
      existsSync(join(REPOSITORY, 'libs', name, 'src/targets.ts'))
    )
    .map((name) => `libs/${name}`)
    .sort();
}
