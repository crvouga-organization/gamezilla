// @io-wall-ok filesystem process
import { join } from 'node:path';
import { SetupError } from './tool-form';

const ui = join(import.meta.dir, '../../../tools-ui');
export async function prepareTools(env: NodeJS.ProcessEnv) {
  if (
    !(await Bun.file(
      join(ui, 'node_modules/@heroui-pro/react/dist/index.js')
    ).exists())
  ) {
    if (!env['HEROUI_AUTH_TOKEN'])
      throw new SetupError(
        'Install HeroUI Pro in tools-ui with your HeroUI login or HEROUI_AUTH_TOKEN.'
      );
    await run(['install', '--frozen-lockfile'], env);
  }
  const buildEnv = { ...env };
  delete buildEnv['HEROUI_AUTH_TOKEN'];
  let compiled = '';
  let pending: Promise<void> | undefined;
  async function refresh() {
    const revision = [
      'main.tsx',
      'draft.ts',
      'upload.tsx',
      'styles.css',
      'vite.config.ts',
    ]
      .map((name) => Bun.file(join(ui, name)).lastModified)
      .join('/');
    if (revision === compiled) return;
    pending ??= run(['run', 'build'], buildEnv)
      .then(() => {
        compiled = revision;
      })
      .finally(() => {
        pending = undefined;
      });
    await pending;
  }
  await refresh();
  return (path: string) => {
    if (path !== '/tools.js' && path !== '/tools.css') return;
    return refresh().then(() => setupAsset(path));
  };
}
async function run(args: string[], env: NodeJS.ProcessEnv) {
  const job = Bun.spawn([process.execPath, ...args], {
    cwd: ui,
    env,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  if (await job.exited)
    throw new SetupError(
      'Tools UI failed. Check the HeroUI Pro installation and run bun run build in tools-ui.'
    );
}
function setupAsset(path: string) {
  return new Response(Bun.file(join(ui, '.cache', path)), {
    headers: {
      'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/css',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'private, no-cache',
    },
  });
}
