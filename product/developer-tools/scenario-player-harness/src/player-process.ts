// @io-wall-ok filesystem process
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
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

const KEPT_LOG_CHARACTERS = 100_000;

function shortenLog(path: string): void {
  const log = readFileSync(path, 'utf8');
  const leftOut = log.length - 2 * KEPT_LOG_CHARACTERS;
  if (leftOut <= 0) return;
  const start = log.slice(0, KEPT_LOG_CHARACTERS);
  const end = log.slice(-KEPT_LOG_CHARACTERS);
  writeFileSync(
    path,
    `${start}\n[${String(leftOut)} characters left out]\n${end}`
  );
}

async function exitCode(
  child: { readonly exited: Promise<number> },
  log: string
): Promise<number> {
  const code = await child.exited;
  shortenLog(log);
  return code;
}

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
  const log = join(folder, `${name}.log`);
  const output = openSync(log, 'a');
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
    stdout: output,
    stderr: output,
  });
  closeSync(output);
  return {
    exited: exitCode(child, log),
    signal: (signal) => {
      child.kill(signal);
    },
  };
}

export async function playerRequest(): Promise<unknown> {
  return Bun.file(requestedPath()).json();
}
