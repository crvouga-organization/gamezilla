// @io-wall-ok process

import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { bootLocalhostStack } from './boot-stack';
import { removeManifest } from './manifest';
import { parseStackOptions } from './stack-options';
import { startWeb, stopChild } from './start-web';

async function serveIsolatedStack() {
  if (!process.connected) throw Error('Expected an IPC parent');
  const finished = new Promise<void>((resolve) => {
    process.once('disconnect', resolve);
  });
  const options = parseStackOptions([
    '--frozen-web',
    '--observability=native',
    '--synthetic-population-workers=0',
  ]);
  const stack = await bootLocalhostStack(
    options,
    true,
    'isolated',
    process.argv.includes('--local-team')
  );
  let web: Awaited<ReturnType<typeof startWeb>> | undefined;
  try {
    const {
      dataDir,
      webOrigin: origin,
      apiOrigin,
      instanceId,
    } = stack.manifest;
    web = await startWeb(
      {
        dataDir,
        instanceId,
        origin,
        apiOrigin,
        frozen: true,
        testHooks: false,
      },
      join(dataDir, 'release')
    );
    process.stdout.write(
      'READY ' +
        JSON.stringify({
          web: stack.manifest.webOrigin,
          idp: stack.manifest.idpOrigins,
          api: stack.manifest.apiOrigin,
          billing: stack.manifest.billingOrigin,
        }) +
        '\n'
    );
    await finished;
  } finally {
    if (web) await stopChild(web);
    await stack.stop();
    removeManifest(join(import.meta.dir, '../../..'), options.instanceId);
    removeTree(stack.manifest.dataDir, { whenLocked: 'leave' });
  }
}

await serveIsolatedStack();
