import {
  type AgentSpec,
  type AgentTool,
  field,
  type LocalOperation,
  type Page,
  SetupError,
} from '@platform/os-server/tool-form';
import type { Project, project } from '../mobile-release-setup-io';
import { type Draft, drafts } from './progress';

type Config = AgentSpec & {
  task: 'ios' | 'android' | 'links';

  execute: (data: FormData) => Promise<Page>;
};
type Workflow = (p: Project, draft: Draft, data: FormData) => LocalOperation;

function start(
  p: Project,
  task: Config['task'],
  workflow: Workflow,
  initial: FormData
) {
  const draft = drafts(
    p,
    task === 'ios' && field(initial, 'scope') === 'reuse' ? 'reuse' : task
  );
  const form = workflow(p, draft.values, initial);
  return {
    pause(data: FormData) {
      draft.save(data);
      return form.pause?.(data);
    },
    restored: Object.keys(draft.values).length > 0,
    view: () =>
      ({
        task: 'repository',
        brand: p.identity.brandName,
        repo: p.repo,
        operation: form.view(),
      }) as const,
    async submit(data: FormData) {
      if (data.has('changeTeam')) draft.clear();
      else draft.save(data);
      const result = await form.submit(data);
      if (result.done && !result.failed) {
        try {
          draft.clear();
        } catch {
          result.warnings = [
            ...(result.warnings ?? []),
            'Changes applied. Could not clear the local draft. Check folder permissions before starting again.',
          ];
        }
      }
      return result;
    },
  };
}

export function connected(
  title: string,
  workflow: Workflow,
  connect: typeof project,
  config: Config
): AgentTool {
  const { task, ...agent } = config;
  let active: ReturnType<typeof start> | undefined;
  return {
    title,
    agent: { ...agent, inputs: { github: 'string', ...agent.inputs } },
    pause: (data) => active?.pause(data),
    view: () =>
      active
        ? active.view()
        : { task: 'connect-repository', testFlight: task === 'ios' },
    async submit(data: FormData): Promise<Page> {
      if (active && data.has('_disconnect')) {
        await active.pause(data);
        active = undefined;
        return {
          content: {
            task: 'notice',
            message:
              'Disconnected. Your draft is saved. Choose an account to continue.',
          },
        };
      }
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = start(p, task, workflow, data);
      return {
        content: active.restored
          ? {
              task: 'notice',
              message:
                'Draft restored. Check the repository and review the saved values before continuing.',
            }
          : {
              task: 'notice',
              message: 'Connected to GitHub. Confirm the repository below.',
            },
      };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
