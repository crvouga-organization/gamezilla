// @io-wall-ok filesystem environment process clock
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { jsonField } from './json-fields';
import { findBudgetOverruns, type RunSummary } from './verify-budget';

function passedWithinBudget(
  task: unknown,
  overBudget: ReadonlySet<string>
): boolean {
  const taskId = jsonField(task, 'taskId');
  if (typeof taskId === 'string' && overBudget.has(taskId)) return false;
  const exitCode = jsonField(jsonField(task, 'execution'), 'exitCode');
  if (exitCode === 0) return true;
  return (
    exitCode === undefined &&
    jsonField(jsonField(task, 'cache'), 'status') === 'HIT'
  );
}

function artifacts(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter(
    (file) =>
      /^[a-f0-9]+\.tar\.zst$/.test(file) &&
      existsSync(join(directory, file.replace('.tar.zst', '-meta.json')))
  );
}

export function restoreVerifyArtifacts(store: string, cache: string): void {
  mkdirSync(cache, { recursive: true });
  for (const archive of artifacts(store)) {
    for (const name of [archive, archive.replace('.tar.zst', '-meta.json')])
      copyFileSync(
        join(store, name),
        join(cache, name),
        constants.COPYFILE_FICLONE
      );
  }
}

function clearAbandonedPublishes(store: string) {
  for (const entry of readdirSync(store, { withFileTypes: true })) {
    const pid = /^\.pending-([1-9]\d{0,8})-[a-zA-Z0-9]{6}$/.exec(
      entry.name
    )?.[1];
    if (!pid || !entry.isDirectory()) continue;
    const path = join(store, entry.name);
    if (Date.now() - lstatSync(path).mtimeMs < 86_400_000) continue;
    try {
      process.kill(Number(pid), 0);
    } catch (error) {
      if (
        !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
      )
        continue;
      if (
        readdirSync(path, { withFileTypes: true }).every(
          (file) =>
            file.isFile() &&
            /^[a-f0-9]+(?:-meta\.json|\.tar\.zst)$/.test(file.name)
        )
      )
        removeTree(path, { whenLocked: 'leave' });
    }
  }
}

export function publishVerifyArtifacts(
  cache: string,
  store: string,
  summary: RunSummary | null,
  env: NodeJS.ProcessEnv = process.env
): void {
  const overBudget = new Set(
    findBudgetOverruns(summary ?? {}, false, env).map((task) => task.taskId)
  );
  const passed = new Set(
    (summary?.tasks ?? [])
      .filter((task) => passedWithinBudget(task, overBudget))
      .map((task) => jsonField(task, 'hash'))
  );
  mkdirSync(store, { recursive: true });
  clearAbandonedPublishes(store);
  const temporary = mkdtempSync(
    join(store, '.pending-' + String(process.pid) + '-')
  );
  try {
    for (const archive of artifacts(cache)) {
      if (!passed.has(archive.replace('.tar.zst', ''))) continue;
      const metadata = archive.replace('.tar.zst', '-meta.json');
      if (existsSync(join(store, archive)) && existsSync(join(store, metadata)))
        continue;
      for (const name of [archive, metadata])
        copyFileSync(
          join(cache, name),
          join(temporary, name),
          constants.COPYFILE_FICLONE
        );
      renameReplacing(join(temporary, archive), join(store, archive));
      renameReplacing(join(temporary, metadata), join(store, metadata));
    }
  } finally {
    removeTree(temporary, { whenLocked: 'leave' });
  }
}
