// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import {
  lockedProviders,
  retiredProviderAddresses,
  retiredStateRemoveArgs,
} from '@product/infra-shared/retired-provider-state';
import {
  initArgs,
  stackDir,
  statePullArgs,
  type Target,
  type TofuPaths,
} from '@product/infra-shared/tofu-command';
import { backupState } from './state-backup';
import { writeLine } from './stdout-line';
import { fail, spawnTool, tofuInit } from './tofu-process';

export function snapshotLockedProviders(
  paths: TofuPaths,
  target: Target
): ReadonlySet<string> {
  return lockedProviders(
    readFileSync(`${stackDir(paths, target.stack)}/.terraform.lock.hcl`, 'utf8')
  );
}

export async function forgetRetiredProviderState(input: {
  paths: TofuPaths;
  target: Target;
  env: Record<string, string>;
  apply: boolean;
  local: boolean;
  locked: ReadonlySet<string>;
}): Promise<boolean> {
  const { paths, target, env, locked } = input;
  if ((await tofuInit(initArgs(paths, target), env)) !== 0)
    fail(`${target.stack}: tofu init failed`);
  const pulled = spawnTool('tofu', statePullArgs(paths, target), {
    env,
    capture: true,
  });
  if (pulled.status !== 0)
    fail(`${target.stack}: tofu state pull failed: ${pulled.stderr}`);
  const addresses = retiredProviderAddresses(pulled.stdout, locked);
  if (addresses.length === 0) return true;
  writeLine(
    `[infra] ${target.stack}: state of retired providers: ${addresses.join(', ')}`
  );
  if (!input.apply) return false;
  if (!input.local) await backupState({ target, env });
  const removed = spawnTool(
    'tofu',
    retiredStateRemoveArgs(paths, target, addresses),
    { env, capture: true }
  );
  if (removed.status !== 0)
    fail(
      `${target.stack}: failed to forget retired provider state: ${removed.stderr}`
    );
  writeLine(
    `[infra] ${target.stack}: retired provider state forgotten; nothing was destroyed`
  );
  return true;
}
