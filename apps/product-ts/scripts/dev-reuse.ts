// @io-wall-ok clock environment process
import { formatDurationMs } from './dev-links';
import { healthyStack } from './dev-reuse-health';
import { startDevTools } from './dev-tools';

const stack = await healthyStack(
  process.cwd(),
  process.env['VITE_PORT'],
  process.env['STORYBOOK_PORT']
).catch(() => false as const);
if (stack) {
  const { webOrigin, storyOrigin } = stack;
  const ms = Date.now() - Number(process.env['WORKSPACE_LAUNCH_START_MS']);
  process.stdout.write(
    `Product: ${webOrigin}/ (already running, checked in ${formatDurationMs(ms)})\nStorybook: ${storyOrigin}/ (already running)\n`
  );
  await startDevTools()?.exited;
} else {
  process.exitCode = 1;
}
