#!/usr/bin/env bun

// @io-wall-ok process environment
import {
  type AgentTool,
  field,
  SetupError,
  type Tool,
} from './pkgs/os-server-ts/src/tool-form';

type Entry = readonly [string, string, () => Promise<AgentTool>];
const mobile: readonly Entry[] = [
  [
    'ads',
    'Google ads',
    async () =>
      (
        await import('./libs/release-gate-harness-ts/operations')
      ).startWorkspaceTool('ads'),
  ],
  [
    'ios',
    'TestFlight',
    async () =>
      (
        await import('./libs/release-gate-harness-ts/operations')
      ).startWorkspaceTool('ios'),
  ],
  [
    'android',
    'Android and Play',
    async () =>
      (
        await import('./libs/release-gate-harness-ts/operations')
      ).startWorkspaceTool('android'),
  ],
  [
    'links',
    'App links',
    async () =>
      (
        await import('./libs/release-gate-harness-ts/operations')
      ).startWorkspaceTool('links'),
  ],
];
const groups: Record<string, readonly Entry[]> = {
  'Mobile releases': [
    ...mobile,
    [
      'mobile:status',
      'Release readiness',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('mobile:status'),
    ],
  ],
  Operations: [
    [
      'obs',
      'Explore traces',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('obs'),
    ],
    [
      'alerts',
      'Open alerts',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('alerts'),
    ],
    [
      'health',
      'Production diagnostics',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('health'),
    ],
    [
      'prod:sql',
      'Production SQL',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('prod:sql'),
    ],
    [
      'inspect',
      'Inspect storage',
      async () =>
        (
          await import('./libs/infra-server-ts/scripts/inspect')
        ).inspectionTool(),
    ],
    [
      'feedback',
      'Bug reports',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('feedback'),
    ],
    [
      'billing:feedback',
      'Cancellation feedback',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('billing:feedback'),
    ],
    [
      'billing:status',
      'Billing readiness',
      async () =>
        (
          await import('./apps/product-ts/scripts/billing-status')
        ).billingStatusTool(),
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
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('gh'),
    ],
    [
      'git:hygiene',
      'Branch review',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('git:hygiene'),
    ],
    [
      'cache:explain',
      'Cache impact',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('cache:explain'),
    ],
  ],
  'Evidence and architecture': [
    [
      'infra:map',
      'Infrastructure map',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('infra:map'),
    ],
    [
      'deps:unused',
      'Unused dependencies',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('deps:unused'),
    ],
    [
      'verify:coverage',
      'Test coverage',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('verify:coverage'),
    ],
    [
      'deps:cycles',
      'Runtime cycles',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('deps:cycles'),
    ],
    [
      'deps:graph',
      'Package dependencies',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('deps:graph'),
    ],
    [
      'ci:stats',
      'CI statistics',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('ci:stats'),
    ],
    [
      'proof',
      'Verification evidence',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('proof'),
    ],
    [
      'conformance',
      'Conformance',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('conformance'),
    ],
    [
      'p10:coverage',
      'Engineering rules',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('p10:coverage'),
    ],
    [
      'cloc',
      'Lines of code',
      async () =>
        (
          await import('./libs/release-gate-harness-ts/operations')
        ).startWorkspaceTool('cloc'),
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
export function dashboard(): Tool & { expiryCode: 0 } {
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
export function listTools() {
  return Object.entries(groups).flatMap(([group, entries]) =>
    entries.map(([id, title]) => ({ group, id, title }))
  );
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length) {
    const { agentRequest } = await import(
      './libs/release-gate-harness-ts/operations'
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
