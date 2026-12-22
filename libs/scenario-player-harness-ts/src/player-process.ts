// @io-wall-ok filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import type { ScenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { playerEnvironment, requestedPath } from './plain-environment';

export type Player = {
  readonly exited: Promise<number>;
  readonly signal: (name: 'SIGTERM' | 'SIGKILL') => void;
};

export type PlayerStart = {
  readonly group: ScenarioGroup;
  readonly entry: string;
  readonly request: unknown;
  readonly folder: string;
  readonly name: string;
  readonly fidelity?: Fidelity;
};

export function startPlayer({
  group,
  entry,
  request,
  folder,
  name,
  fidelity = 'in-process',
}: PlayerStart): Player {
  mkdirSync(folder, { recursive: true });
  const requestFile = join(folder, `${name}.request.json`);
  writeFileSync(requestFile, JSON.stringify(request));
  const log = Bun.file(join(folder, `${name}.log`));
  const child = Bun.spawn({
    cmd: [
      process.execPath,
      'test',
      '--tsconfig-override',
      join(REPOSITORY, 'tsconfig.json'),
      '--conditions=browser',
      '--conditions=development',
      ...group.preloads.flatMap((path) => [
        '--preload',
        join(REPOSITORY, path),
      ]),
      entry,
    ],
    cwd: dirname(entry),
    env: playerEnvironment(requestFile, fidelity),
    stdin: 'ignore',
    stdout: log,
    stderr: log,
  });
  return {
    exited: child.exited,
    signal: (signal) => {
      child.kill(signal);
    },
  };
}

export async function playerRequest(): Promise<unknown> {
  return Bun.file(requestedPath()).json();
}
