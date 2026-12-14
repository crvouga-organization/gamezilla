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
  '<label><input type="checkbox" name="protect">Create missing main-only mobile environments</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';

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
          '<p>Use the host GitHub CLI account or a temporary <a href="https://github.com/settings/tokens" target="_blank">GitHub token</a> with repository, environment and Actions access.</p><label>Optional GitHub token<input name="github" type="password"></label><button>Check repository</button>',
    async submit(data: FormData): Promise<Page> {
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = workflow(p, data);
      heading =
        '<p>' +
        escape(p.identity.brandName) +
        ' · <a target="_blank" href="https://github.com/' +
        escape(p.repo) +
        '/settings/environments">' +
        escape(p.repo) +
        '</a></p>';

      return { html: '' };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
