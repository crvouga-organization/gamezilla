// @io-wall-ok process environment
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const harness = join(root, 'pkgs/ui-root-harness-ts');

/** The lean build: no docs pages, no prop tables, and source maps to read coverage with. */
export const CHECKS_STORYBOOK = join(harness, '.cache/storybook-checks');

export async function buildChecksStorybook(directory: string): Promise<void> {
  const build = Bun.spawn(
    ['bunx', 'storybook', 'build', '-c', 'storybook', '-o', directory],
    {
      cwd: harness,
      env: {
        ...process.env,
        NODE_OPTIONS: '--max-old-space-size=8192',
        STORYBOOK_CHECKS: '1',
        STORYBOOK_DISABLE_TELEMETRY: '1',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    }
  );
  const [code, stdout, stderr] = await Promise.all([
    build.exited,
    new Response(build.stdout).text(),
    new Response(build.stderr).text(),
  ]);
  if (code !== 0)
    throw new Error(
      `Storybook did not build (exit ${code})\n${`${stdout}\n${stderr}`.slice(-4000)}`
    );
}
