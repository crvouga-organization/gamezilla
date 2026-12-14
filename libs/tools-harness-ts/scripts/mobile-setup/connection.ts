import {
  type AgentSpec,
  type AgentTool,
  escape,
  field,
  type Page,
  SetupError,
  type Tool,
} from '@pkgs/os-server-ts/tool-form';
import type { Project, project } from '../mobile-release-setup-io';
import { type Draft, drafts } from './progress';
export const save =
  '<h4>Save to GitHub</h4><label><input type="checkbox" name="protect">For first-time setup, create any missing mobile environments and restrict deployments to main</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';

type Config = AgentSpec & {
  task: 'ios' | 'android' | 'links';
  options?: string;
  execute: (data: FormData) => Promise<Page>;
};
type Workflow = (
  p: Project,
  draft: Draft,
  data: FormData
) => Pick<Tool, 'view' | 'submit'>;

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
  const heading = `<p>${escape(p.identity.brandName)} · <a target="_blank" href="https://github.com/${escape(p.repo)}">${escape(p.repo)}</a></p>`;
  return {
    pause: draft.save,
    restored: Object.keys(draft.values).length > 0,
    view: () =>
      heading +
      form.view() +
      '<p><small>Continue or save to keep setup fields on this host. Drafts exclude credentials, files and approvals. After restarting, reconnect and reattach private files.</small></p><button name="_disconnect" value="yes" formnovalidate>Change connection</button>',
    async submit(data: FormData) {
      if (data.has('changeTeam')) draft.clear();
      else draft.save(data);
      const result = await form.submit(data);
      if (result.done && !result.failed) {
        try {
          draft.clear();
        } catch {
          result.html +=
            '<p role="alert">Changes applied. Could not clear the local draft. Check folder permissions before starting again.</p>';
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
  const { options = '', task, ...agent } = config;
  let active: ReturnType<typeof start> | undefined;
  return {
    title,
    agent: { ...agent, inputs: { github: 'string', ...agent.inputs } },
    pause: (data) => active?.pause(data),
    view: () =>
      active
        ? active.view()
        : options +
          '<h2>Connect to GitHub</h2><p>Use the account signed in on this host to check the repository and load your draft. This step only reads settings.</p><details><summary>Use a different GitHub account</summary><p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank">Create a fine-grained token</a> and select your personal repository. Grant access to Actions, environments, secrets and variables. Generate the token, then paste it below.</p><label>Temporary GitHub token<input name="github" type="password" autocomplete="off"></label></details><button>Check repository and continue</button>',
    async submit(data: FormData): Promise<Page> {
      if (active && data.has('_disconnect')) {
        active.pause(data);
        active = undefined;
        return {
          html: '<p role="status">Disconnected. Your draft is saved. Choose an account to continue.</p>',
        };
      }
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = start(p, task, workflow, data);
      return {
        html: active.restored
          ? '<p role="status">Draft restored. Check the repository and review the saved values before continuing.</p>'
          : '<p role="status">Connected to GitHub. Confirm the repository below.</p>',
      };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
