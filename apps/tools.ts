#!/usr/bin/env bun

// @io-wall-ok process environment
import {
  type AgentTool,
  field,
  SetupError,
  type Tool,
} from '../platform/system/os-server/src/tool-form';
import {
  agentRequest,
  startWorkspaceTool,
} from '../product/developer-tools/release-gate-harness/operations';

type Entry = readonly [string, string, () => Promise<AgentTool>];
function operation(
  id: Parameters<typeof startWorkspaceTool>[0],
  title: string
): Entry {
  return [id, title, () => startWorkspaceTool(id)];
}

const mobile: readonly Entry[] = [
  operation('ads', 'Google ads'),
  operation('ios', 'TestFlight'),
  operation('android', 'Android and Play'),
  operation('links', 'App links'),
];
const groups: Record<string, readonly Entry[]> = {
  'Mobile releases': [
    ...mobile,
    operation('mobile:status', 'Release readiness'),
  ],
  Operations: [
    operation('obs', 'Explore traces'),
    operation('alerts', 'Open alerts'),
    operation('health', 'Production diagnostics'),
    operation('prod:sql', 'Production SQL'),
    [
      'inspect',
      'Inspect storage',
      async () =>
        (
          await import('../product/infrastructure/infra-server/scripts/inspect')
        ).inspectionTool(),
    ],
    operation('feedback', 'Bug reports'),
    operation('billing:feedback', 'Cancellation feedback'),
    [
      'billing:status',
      'Billing readiness',
      async () =>
        (await import('./stack/scripts/billing-status')).billingStatusTool(),
    ],
  ],
  Development: [
    [
      'psql',
      'Local PostgreSQL',
      async () =>
        (
          await import('../platform/sql/postgres-local-shared/scripts/psql')
        ).postgresTool(),
    ],
    [
      'sims:open',
      'Open simulators',
      async () => (await import('./stack/scripts/open-sims')).simulatorsTool(),
    ],
    operation('gh', 'GitHub Actions'),
    operation('git:hygiene', 'Branch review'),
    operation('cache:explain', 'Cache impact'),
  ],
  'Evidence and architecture': [
    operation('infra:map', 'Infrastructure map'),
    operation('deps:unused', 'Unused dependencies'),
    operation('verify:coverage', 'Test coverage'),
    operation('deps:cycles', 'Runtime cycles'),
    operation('deps:graph', 'Package dependencies'),
    operation('ci:stats', 'CI statistics'),
    operation('proof', 'Verification evidence'),
    operation('conformance', 'Conformance'),
    operation('p10:coverage', 'Engineering rules'),
    operation('cloc', 'Lines of code'),
  ],
  'Access and secrets': [
    [
      'workspace:auth',
      'Workspace access',
      async () =>
        (
          await import(
            '../product/infrastructure/infra-secrets-server/scripts/workspace-auth'
          )
        ).workspaceTool(),
    ],
    [
      'secrets:seed',
      'Development secrets',
      async () =>
        (
          await import(
            '../product/infrastructure/infra-secrets-server/scripts/secrets-seed'
          )
        ).seedTool('dev'),
    ],
    [
      'secrets:prd',
      'Production secrets',
      async () =>
        (
          await import(
            '../product/infrastructure/infra-secrets-server/scripts/secrets-seed'
          )
        ).seedTool('prd'),
    ],
    [
      'secrets:turbo-token',
      'Remote cache token',
      async () =>
        (
          await import(
            '../product/infrastructure/infra-secrets-server/scripts/turbo-token-rotate'
          )
        ).rotationTool(),
    ],
  ],
};
async function selectTool(id: string) {
  const entry = Object.values(groups)
    .flat()
    .find(([key]) => key === id);
  if (!entry) throw new SetupError('Choose a listed tool.');
  return entry[2]();
}
const descriptions: Record<string, string> = {
  ads: 'Connect AdSense and AdMob, check seller files and review changes.',
  ios: 'Set up signing, invite testers or start an iPhone build.',
  android: 'Prepare an upload key and a signed Android bundle.',
  links: 'Connect your production website to a published Android app.',
};
function menu(paused: Map<string, Tool>) {
  return {
    task: 'release-directory',
    choices: mobile.map(([id, title]) => ({
      id,
      title,
      paused: paused.has(id),
      description: descriptions[id] ?? '',
    })),
  } as const;
}
function dashboard(): Tool & { expiryCode: 0 } {
  const paused = new Map<string, Tool>();
  let active: Tool | undefined;
  return {
    expiryCode: 0,
    get title() {
      return active?.title ?? 'Workspace tools';
    },
    get liveStatus() {
      return active?.liveStatus;
    },
    get active() {
      return Boolean(active);
    },
    view: () => (active ? active.view() : menu(paused)),
    async submit(data) {
      if (active && data.has('_menu')) {
        await active.pause?.(data);
        active = undefined;
        return {
          content: {
            task: 'notice',
            message:
              'Paused. Choose Resume to continue. No release changes were requested.',
          },
        };
      }
      if (active) return active.submit(data);
      const id = field(data, 'tool');
      const entry = mobile.find(([key]) => key === id);
      if (!entry) throw new SetupError('Choose a setup task.');
      active = paused.get(id) ?? (await entry[2]());
      paused.set(id, active);
      return { content: '' };
    },
  };
}
function listTools() {
  return Object.entries(groups).flatMap(([group, entries]) =>
    entries.map(([id, title]) => ({ group, id, title }))
  );
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length) {
    const result = await agentRequest(args, {
      list: listTools,
      select: selectTool,
    });
    process.stdout.write(JSON.stringify({ version: 1, ...result }) + '\n');
    process.exitCode = result.ok ? 0 : 1;
  } else {
    const { serveSetup } = await import(
      '../platform/system/os-server/src/setup-web'
    );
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
