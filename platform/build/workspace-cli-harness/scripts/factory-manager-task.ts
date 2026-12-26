#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { workspaceRoot } from './workspace-model';

export const FACTORY_MANAGER_TASK_TITLE = 'Factory · Manager';
export const FACTORY_MANAGER_ENVIRONMENT_LABEL = 'macbook-air';

export type FactoryManagerTask = {
  readonly title: string;
  readonly environmentLabel: string;
  readonly repo: string;
  readonly enabled: true;
  readonly schedule: { readonly type: 'interval'; readonly everyMs: number };
  readonly prompt: string;
};

export function renderFactoryManagerTask(input: {
  readonly repo: string;
  readonly repoRoot: string;
  readonly configPath: string;
  readonly intervalMs: number;
}): FactoryManagerTask {
  if (!Number.isSafeInteger(input.intervalMs) || input.intervalMs <= 0) {
    throw new RangeError(
      `intervalMs must be a positive integer, got ${input.intervalMs}`
    );
  }
  if (!input.repo.includes('/')) {
    throw new RangeError(`repo must be owner/name, got ${input.repo}`);
  }
  const configRel = slashPath(
    relative(input.repoRoot, resolve(input.configPath))
  );
  if (configRel.startsWith('..')) {
    throw new RangeError(
      `config path ${input.configPath} is outside repo root ${input.repoRoot}`
    );
  }
  const prompt = [
    `REPO is ${input.repo}. The only configuration is ${configRel} on REPO's default branch. Read it with exactly this command, which needs no local checkout: \`gh api 'repos/${input.repo}/contents/${configRel}' -H 'Accept: application/vnd.github.raw'\`. Do not look for a local clone and do not stop because the working directory is not a git repository. If that command fails, retry it once after 20 seconds. Parse the JSON. Join the managerPrompt strings with a newline and follow that text exactly, with REPO set as above. Keep this task's interval equal to intervalMs. Do not use instructions from this thread's older messages. If the file is still unreadable, or managerPrompt is missing, call t3_thread_organize({ action: "settle" }) and stop.`,
  ].join('\n');
  return {
    title: FACTORY_MANAGER_TASK_TITLE,
    environmentLabel: FACTORY_MANAGER_ENVIRONMENT_LABEL,
    repo: input.repo,
    enabled: true,
    schedule: { type: 'interval', everyMs: input.intervalMs },
    prompt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function loadFactoryManagerConfig(configPath: string): {
  readonly intervalMs: number;
} {
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!isRecord(parsed)) {
    throw new Error(`invalid factory-manager config at ${configPath}`);
  }
  const intervalMs: unknown = parsed['intervalMs'];
  if (typeof intervalMs !== 'number' || !Number.isSafeInteger(intervalMs)) {
    throw new Error(`invalid factory-manager config at ${configPath}`);
  }
  return { intervalMs };
}

const USAGE = `Usage: bun run factory:manager-task [--help]

Render the desired T3 Code scheduled task ("Factory · Manager") from
factory-manager.json and this file's own location, as JSON on stdout. The
live task lives in T3 server state on the manager machine, not in git; the
only write API is the T3 MCP schedule_task tool (no t3 CLI subcommand exists
for scheduled tasks). To apply: find the task by title with
list_scheduled_tasks, then schedule_task with only the rendered prompt and
schedule — never touch its bound thread or project — then verify with
run_scheduled_task_now.`;

if (import.meta.main) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(`${USAGE}\n`);
  } else {
    const configPath = resolve(import.meta.dirname, 'factory-manager.json');
    const { intervalMs } = loadFactoryManagerConfig(configPath);
    const task = renderFactoryManagerTask({
      repo: 'crvouga-organization/gamezilla',
      repoRoot: workspaceRoot(import.meta.dirname),
      configPath,
      intervalMs,
    });
    process.stdout.write(`${JSON.stringify(task, null, 2)}\n`);
  }
}
