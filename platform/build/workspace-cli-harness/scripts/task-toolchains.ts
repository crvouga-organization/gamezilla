// @io-wall-ok process
import { join } from 'node:path';
import { capture } from '@platform/os-server/command';

export type TaskToolchain = {
  readonly taskId: string;
  readonly directory: string;
  readonly tools: readonly string[];
};

export const TASK_TOOLCHAINS: readonly TaskToolchain[] = [
  {
    taskId: '@product/experience-coverage-harness#test',
    directory: '.',
    tools: ['http:chrome-for-testing'],
  },
  {
    taskId: '//#task:verify:coverage',
    directory: '.',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-schema-harness#test',
    directory: 'platform/db/db-schema-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-schema-harness#test:contract',
    directory: 'platform/db/db-schema-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-schema-harness#formal-nightly',
    directory: 'platform/db/db-schema-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-indexes-formal-harness#test',
    directory: 'platform/db/db-indexes-formal-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-indexes-formal-harness#test:contract',
    directory: 'platform/db/db-indexes-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/db-indexes-formal-harness#formal-nightly',
    directory: 'platform/db/db-indexes-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@product/game-session-formal-harness#test',
    directory: 'product/play/game-session-formal-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@product/game-session-formal-harness#test:contract',
    directory: 'product/play/game-session-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/matchmaking-formal-harness#test',
    directory: 'platform/matchmaking/matchmaking-formal-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/matchmaking-formal-harness#test:contract',
    directory: 'platform/matchmaking/matchmaking-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/outbox-formal-harness#test',
    directory: 'platform/outbox/outbox-formal-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/outbox-formal-harness#test:contract',
    directory: 'platform/outbox/outbox-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/room-formal-harness#test',
    directory: 'platform/room/room-formal-harness',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/room-formal-harness#test:contract',
    directory: 'platform/room/room-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/room-formal-harness#formal-nightly',
    directory: 'platform/room/room-formal-harness',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/sync-engine-harness#test',
    directory: '.',
    tools: ['http:lean', 'http:apalache', 'java'],
  },
  {
    taskId: '@platform/sync-engine-harness#formal-nightly',
    directory: '.',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@platform/quint-server#test',
    directory: '.',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@product/billing-harness#test',
    directory: '.',
    tools: ['http:apalache', 'java'],
  },
  {
    taskId: '@product/billing-harness#formal-nightly',
    directory: '.',
    tools: ['http:apalache', 'java'],
  },
];

export function toolchainsFor(
  taskIds: readonly string[]
): readonly TaskToolchain[] {
  return TASK_TOOLCHAINS.filter((entry) => taskIds.includes(entry.taskId));
}

export function executionToolchainsFor(
  taskIds: readonly string[]
): readonly TaskToolchain[] {
  const formal = toolchainsFor(taskIds);
  const taskId = '@product/infra-server#test';
  return taskIds.includes(taskId)
    ? [...formal, { taskId, directory: '.', tools: ['opentofu', 'conftest'] }]
    : formal;
}

export function installTaskToolchains(
  taskIds: readonly string[],
  root: string
): void {
  for (const entry of executionToolchainsFor(taskIds)) {
    const result = capture('mise', ['install', '--yes', ...entry.tools], {
      cwd: join(root, entry.directory),
    });
    if (result.status !== 0) {
      throw new Error(
        `task toolchain for ${entry.taskId} did not install:\n${result.stdout}${result.stderr}`
      );
    }
    process.stdout.write(
      `turbo-ci-run: installed ${entry.tools.join(', ')} for ${entry.taskId}\n`
    );
  }
}
