#!/usr/bin/env bun

// @io-wall-ok process environment
import {
  type AgentTool,
  escape,
  field,
  SetupError,
  type Tool,
} from './pkgs/os-server-ts/src/tool-form';

type Entry = readonly [string, string, () => Promise<AgentTool>];
const groups: Record<string, readonly Entry[]> = {
  'Mobile releases': [
    [
      'ios',
      'TestFlight',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/mobile-release-setup')
        ).iosTool(),
    ],
    [
      'android',
      'Android and Play',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/mobile-setup/android')
        ).androidTool(),
    ],
    [
      'links',
      'App links',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/mobile-setup/links')
        ).linksTool(),
    ],
  ],
  Development: [
    [
      'psql',
      'Local PostgreSQL',
      async () =>
        (
          await import('./pkgs/postgres-local-shared-ts/scripts/psql')
        ).postgresTool(),
    ],
    [
      'sims:open',
      'Open simulators',
      async () =>
        (await import('./apps/product-ts/scripts/open-sims')).simulatorsTool(),
    ],
    [
      'gh',
      'GitHub Actions',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/open-actions')
        ).default(),
    ],
  ],
  'Access and secrets': [
    [
      'workspace:auth',
      'Workspace access',
      async () =>
        (
          await import('./libs/secrets-server-ts/scripts/workspace-auth')
        ).workspaceTool(),
    ],
    [
      'secrets:seed',
      'Development secrets',
      async () =>
        (
          await import('./libs/secrets-server-ts/scripts/secrets-seed')
        ).seedTool('dev'),
    ],
    [
      'secrets:prd',
      'Production secrets',
      async () =>
        (
          await import('./libs/secrets-server-ts/scripts/secrets-seed')
        ).seedTool('prd'),
    ],
    [
      'secrets:turbo-token',
      'Remote cache token',
      async () =>
        (
          await import('./libs/secrets-server-ts/scripts/turbo-token-rotate')
        ).rotationTool(),
    ],
  ],
};
export async function selectTool(id: string) {
  const entry = Object.values(groups)
    .flat()
    .find(([key]) => key === id);
  if (!entry) throw new SetupError('Choose a listed tool.');
  return entry[2]();
}
function menu() {
  return (
    '<p>Choose one tool. This private session closes when you finish or cancel.</p>' +
    Object.entries(groups)
      .map(
        ([group, entries]) =>
          '<section><h2>' +
          escape(group) +
          '</h2><ul>' +
          entries
            .map(
              ([id, label]) =>
                '<li><button name="tool" value="' +
                escape(id) +
                '">' +
                escape(label) +
                '</button></li>'
            )
            .join('') +
          '</ul></section>'
      )
      .join('')
  );
}
export function dashboard(): Tool {
  let active: Tool | undefined;
  return {
    title: 'Workspace tools',
    view: () =>
      active ? '<h2>' + escape(active.title) + '</h2>' + active.view() : menu(),
    async submit(data) {
      if (active) return active.submit(data);
      active = await selectTool(field(data, 'tool'));
      return { html: '' };
    },
  };
}
export function listTools() {
  return Object.entries(groups).flatMap(([group, entries]) =>
    entries.map(([id, title]) => ({ group, id, title }))
  );
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length) {
    const { agentRequest } = await import(
      './libs/tools-harness-ts/scripts/tool-agent'
    );
    const result = await agentRequest(args, {
      list: listTools,
      select: selectTool,
    });
    process.stdout.write(JSON.stringify({ version: 1, ...result }) + '\n');
    process.exitCode = result.ok ? 0 : 1;
  } else {
    const { serveSetup } = await import('./pkgs/os-server-ts/src/setup-web');
    if (process.env['WORKSPACE_LAUNCH_LOG']) {
      void serveSetup(dashboard(), true).then(
        (finished) => {
          if (finished) process.exit(process.exitCode ?? 0);
        },
        () => {
          process.stderr.write(
            'Tools could not start. Check the Tailscale connection and port.\n'
          );
          process.exit(1);
        }
      );
    } else await serveSetup(dashboard());
  }
}
