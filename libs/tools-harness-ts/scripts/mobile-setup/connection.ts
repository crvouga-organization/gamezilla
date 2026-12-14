import {
  type AgentSpec,
  type AgentTool,
  escape,
  field,
  type Page,
  SetupError,
  type Tool,
} from '@pkgs/os-server-ts/tool-form';
import { type Project, project } from '../mobile-release-setup-io';
export const save =
  '<h4>Save to GitHub</h4><label><input type="checkbox" name="protect">For first-time setup, create any missing mobile environments and restrict deployments to main</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';

export function connected(
  title: string,
  workflow: (p: Project, data: FormData) => Pick<Tool, 'view' | 'submit'>,
  connect = project,
  config: AgentSpec & { options?: string }
): AgentTool {
  const { options = '', ...agent } = config;
  let active: Pick<Tool, 'view' | 'submit'> | undefined;
  let heading = '';
  return {
    title,
    agent: {
      ...agent,
      inputs: { github: 'string', ...agent.inputs },
      execute:
        agent.execute ??
        (async (data) => {
          const p = await connect(field(data, 'github'));
          data.set('save', 'on');
          return workflow(p, data).submit(data);
        }),
    },
    view: () =>
      active
        ? heading + active.view()
        : options +
          '<p>Already signed in on this host? Click <strong>Check repository and continue</strong>. This only reads your repository settings.</p><details><summary>Use a different GitHub account</summary><p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank">Create a fine-grained token</a> and select your personal repository. Grant access to Actions, environments, secrets and variables. Generate the token, then paste it below.</p><label>Temporary GitHub token<input name="github" type="password" autocomplete="off"></label></details><button>Check repository and continue</button>',
    async submit(data: FormData): Promise<Page> {
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = workflow(p, data);
      heading =
        '<p>' +
        escape(p.identity.brandName) +
        ' · <a target="_blank" href="https://github.com/' +
        escape(p.repo) +
        '">' +
        escape(p.repo) +
        '</a></p>';

      return {
        html: '<p role="status">Connected to GitHub. Confirm the repository below.</p>',
      };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
