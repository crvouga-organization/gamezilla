import {
  type AgentSpec,
  type AgentTool,
  field,
  type Page,
  SetupError,
  type Tool,
} from '@pkgs/os-server-ts/tool-form';
import type { Project, project } from '../mobile-release-setup-io';
import { attachmentInfo, clearUploads, updateAttachment } from './attachment';
import { type Draft, drafts } from './progress';

type Config = AgentSpec & {
  task: 'ios' | 'android' | 'links';
  execute: (data: FormData) => Promise<Page>;
};
type Workflow = (
  p: Project,
  draft: Draft,
  data: FormData
) => Promise<Pick<Tool, 'view' | 'submit'>>;

async function start(
  p: Project,
  task: Config['task'],
  workflow: Workflow,
  initial: FormData
) {
  const draft = drafts(
    p,
    task === 'ios' && field(initial, 'scope') === 'reuse' ? 'reuse' : task
  );
  const form = await workflow(p, draft.values, initial);

  async function pause(data: FormData) {
    draft.save(data);
    if (task === 'ios') await updateAttachment(p, form.view(), data);
  }
  return {
    pause,
    view: () => {
      const view = form.view();
      return {
        ...view,
        ...attachmentInfo(p, view),
        brand: p.identity.brandName,
        repo: p.repo,
        fields: draft.fields,
      };
    },
    async submit(data: FormData) {
      const view = form.view();
      if (data.has('changeTeam')) {
        clearUploads(p, view);
        draft.clear();
      } else await pause(data);
      const result = await form.submit(data);

      if (result.done && !result.failed) {
        try {
          clearUploads(p, view);
          draft.clear();
        } catch {
          result.message +=
            ' Changes applied. Could not clear the local draft. Check folder permissions before starting again.';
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
): AgentTool & Tool {
  const { task, execute, ...agent } = config;
  let active: Awaited<ReturnType<typeof start>> | undefined;
  return {
    title,
    execute,
    agent: { ...agent, inputs: { github: 'string', ...agent.inputs } },
    pause: (data) => active?.pause(data),
    view: () => (active ? active.view() : { step: 'connect', task }),
    async submit(data: FormData): Promise<Page> {
      if (active && data.has('_disconnect')) {
        await active.pause(data);
        active = undefined;
        return { message: '' };
      }
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = await start(p, task, workflow, data);
      return { message: '' };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
