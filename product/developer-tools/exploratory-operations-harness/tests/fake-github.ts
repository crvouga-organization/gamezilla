import type {
  GhResult,
  GitHubAccess,
} from '@product/exploratory-findings-server/gh-command';
import type { WorkflowRun } from '../src/workflow-runs';

type Answer = (args: readonly string[]) => GhResult | null;

export function answered(value: unknown): GhResult {
  return { ok: true, stdout: JSON.stringify(value), stderr: '' };
}

export function fakeGitHub(answer: Answer) {
  const calls: string[] = [];
  const access: GitHubAccess = {
    repository: 'example/repo',
    gh: async (args) => {
      calls.push(args.join(' '));
      return (
        answer(args) ?? {
          ok: false,
          stdout: '',
          stderr: `no answer for ${args.join(' ')}`,
        }
      );
    },
    pause: () => Promise.resolve(),
  };
  return { access, calls };
}

export function workflowRun(changes: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 1,
    path: '.github/workflows/verify-exploratory-testing.yml',
    event: 'schedule',
    status: 'completed',
    conclusion: 'success',
    created_at: '2026-12-22T10:00:00Z',
    updated_at: '2026-12-22T10:30:00Z',
    ...changes,
  };
}
