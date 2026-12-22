import { join } from 'node:path';
import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import {
  readGitHub,
  repeatedly,
} from '@libs/exploratory-findings-server-ts/gh-command';
import type { ExplorationState } from '@libs/exploratory-testing-harness-ts/exploration-state';
import { readExplorationState } from '@libs/exploratory-testing-harness-ts/exploration-state';
import { readJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import * as z from 'zod';

export const STATE_ARTIFACT = 'exploration-state';
export const STATE_FILE = 'state.json';

const ARTIFACTS = z.object({
  artifacts: z.array(
    z.object({
      expired: z.boolean(),
      created_at: z.iso.datetime(),
      workflow_run: z
        .object({
          id: z.int(),
          repository_id: z.int(),
          head_repository_id: z.int(),
          head_branch: z.string().nullable(),
        })
        .nullable(),
    })
  ),
});

export type SavedState = {
  readonly state: ExplorationState | null;
  readonly note: string;
};

async function newestRunWithState(
  access: GitHubAccess
): Promise<number | null> {
  const { artifacts } = ARTIFACTS.parse(
    await readGitHub(access, [
      `repos/${access.repository}/actions/artifacts?name=${STATE_ARTIFACT}&per_page=50`,
    ])
  );
  const trusted = artifacts.flatMap(({ expired, created_at, workflow_run }) =>
    !expired &&
    workflow_run !== null &&
    workflow_run.head_branch === 'main' &&
    workflow_run.head_repository_id === workflow_run.repository_id
      ? [{ at: created_at, run: workflow_run.id }]
      : []
  );
  return trusted.toSorted((a, b) => (a.at < b.at ? 1 : -1)).at(0)?.run ?? null;
}

export function stateFrom(path: string): SavedState {
  try {
    const state = readExplorationState(readJsonFile(path));
    return {
      state,
      note: `continues from generation ${String(state.generation)}`,
    };
  } catch (error) {
    return {
      state: null,
      note: `starts over, because the saved state cannot be read: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`,
    };
  }
}

export async function downloadState(
  access: GitHubAccess,
  folder: string
): Promise<SavedState> {
  const run = await newestRunWithState(access);
  if (run === null)
    return { state: null, note: 'starts fresh, because no state is saved' };
  await repeatedly(access, [
    'run',
    'download',
    String(run),
    '--repo',
    access.repository,
    '--name',
    STATE_ARTIFACT,
    '--dir',
    folder,
  ]);
  return stateFrom(join(folder, STATE_FILE));
}
