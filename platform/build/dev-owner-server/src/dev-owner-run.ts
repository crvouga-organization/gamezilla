// @io-wall-ok environment
import { beginRun } from './dev-owner-boot';
import { gcDevOwner } from './dev-owner-gc';
import { inheritedOwnerBoot, ownerRoot } from './dev-owner-paths';
import { ownerBootRecords } from './dev-owner-state';

export async function openOwnerRun(rootPath: string): Promise<{
  env: NodeJS.ProcessEnv;
  close(): Promise<void>;
}> {
  const root = ownerRoot(rootPath);
  const inheritedBoot = inheritedOwnerBoot(root);
  if (
    inheritedBoot &&
    ownerBootRecords(root).some((entry) => entry.id === inheritedBoot)
  )
    return { env: process.env, async close() {} };
  await gcDevOwner(root);
  const { boot, env, watchdog } = beginRun(root, inheritedBoot);
  return {
    env,
    async close() {
      try {
        await gcDevOwner(root, true, { onlyBoot: boot });
      } finally {
        watchdog.kill('SIGTERM');
      }
    },
  };
}
