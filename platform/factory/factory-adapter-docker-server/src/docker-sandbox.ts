// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import type { Sandbox } from '@platform/factory-shared/agent-ports';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { sandbox } from './container';
import type { SandboxConfig } from './sandbox-config';
import { diskFiles } from './wall-node-fs';
import { workspace } from './workspace';

export type SandboxSettings = {
  readonly root: string;
  readonly tools: string;
  readonly path: string;
  readonly home: string | undefined;
  readonly runtime: string;
  readonly user: string;
};

export function dockerSandbox(
  settings: SandboxSettings,
  config: SandboxConfig
): Sandbox {
  const { root, tools, path, home } = settings;
  const env = { PATH: path, HOME: home };
  const built = spawnSync(
    'docker',
    ['build', '--quiet', '-t', config.image, '-'],
    {
      encoding: 'utf8',
      input: config.dockerfile,
      timeout: 300_000,
      env,
    }
  );
  if (built.status !== 0)
    throw new Unavailable('The sandbox image did not build');
  const mine = path.split(':').filter((entry) => entry.startsWith(`${tools}/`));
  const box = sandbox(
    (name, args, timeout) =>
      spawnSync(name, [...args], {
        encoding: 'utf8',
        timeout,
        maxBuffer: 32 * 1024 * 1024,
        env,
      }),
    {
      image: config.image,
      root,
      user: settings.user,
      path: [
        dirname(settings.runtime),
        ...mine,
        '/usr/local/bin:/usr/bin:/bin',
      ].join(':'),
      readOnly: [tools],
    }
  );
  const git = (args: string[]) => {
    const done = spawnSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      timeout: 120_000,
      env,
    });
    if (done.status !== 0) throw new Error(`git ${args[0]} failed`);
    return done.stdout;
  };
  return workspace(diskFiles(root, git), box, config);
}
