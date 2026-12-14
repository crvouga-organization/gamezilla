import {
  type AgentSpec,
  type AgentTool,
  field,
  type LocalOperation,
  type Page,
  SetupError,
} from '@pkgs/os-server-ts/tool-form';
import { type Project, project } from '../mobile-release-setup-io';
export function connected(
  title: string,
  workflow: (p: Project, data: FormData) => LocalOperation,
  connect = project,
  config: AgentSpec & { testFlight?: true }
): AgentTool {
  const { testFlight, ...agent } = config;
  let active: LocalOperation | undefined;
  let context = { repo: '', brand: '' };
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
        ? {
            task: 'repository',
            repo: context.repo,
            brand: context.brand,
            operation: active.view(),
          }
        : { task: 'connect-repository', testFlight: testFlight === true },
    async submit(data: FormData): Promise<Page> {
      if (active) return active.submit(data);
      const p = await connect(field(data, 'github'));
      active = workflow(p, data);
      context = { brand: p.identity.brandName, repo: p.repo };
      return { content: '' };
    },
  };
}
export function confirmed(data: FormData) {
  if (!data.has('save')) throw new SetupError('Confirm the GitHub changes.');
}
