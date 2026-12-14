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
const mobile: readonly Entry[] = [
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
];
const groups: Record<string, readonly Entry[]> = {
  'Mobile releases': [
    ...mobile,
    [
      'mobile:status',
      'Release readiness',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).mobileReadiness(),
    ],
  ],
  Operations: [
    [
      'obs',
      'Explore traces',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tool-traces')
        ).observationTool(),
    ],
    [
      'alerts',
      'Open alerts',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/alerts')
        ).default(),
    ],
    [
      'health',
      'Production diagnostics',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).productionDiagnostics(),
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
          await import('./libs/tools-harness-ts/scripts/tools/feedback')
        ).default(),
    ],
    [
      'billing:feedback',
      'Cancellation feedback',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/billing')
        ).default(),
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
    [
      'git:hygiene',
      'Branch review',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).branchReview(),
    ],
    [
      'cache:explain',
      'Cache impact',
      async () =>
        (await import('./libs/tools-harness-ts/scripts/tools/cache')).default(),
    ],
  ],
  'Evidence and architecture': [
    [
      'infra:map',
      'Infrastructure map',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).infrastructureMap(),
    ],
    [
      'deps:unused',
      'Unused dependencies',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).unusedDependencies(),
    ],
    [
      'verify:coverage',
      'Test coverage',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).testCoverage(),
    ],
    [
      'deps:cycles',
      'Runtime cycles',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).runtimeCycles(),
    ],
    [
      'deps:graph',
      'Package dependencies',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/dependencies')
        ).default(),
    ],
    [
      'ci:stats',
      'CI statistics',
      async () =>
        (await import('./libs/tools-harness-ts/scripts/tools/stats')).default(),
    ],
    [
      'proof',
      'Verification evidence',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).verificationEvidence(),
    ],
    [
      'conformance',
      'Conformance',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).conformance(),
    ],
    [
      'p10:coverage',
      'Engineering rules',
      async () =>
        (
          await import('./libs/tools-harness-ts/scripts/tools/reports')
        ).engineeringRules(),
    ],
    [
      'cloc',
      'Lines of code',
      async () =>
        (await import('./libs/tools-harness-ts/scripts/tools/lines')).default(),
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
  ios: 'Set up signing, invite testers or start an iPhone build.',
  android: 'Prepare an upload key and a signed Android bundle.',
  links: 'Connect your production website to a published Android app.',
};
function menu(paused: Map<string, Tool>) {
  const choices = mobile.map(
    ([id, title]) =>
      `<li><button name="tool" value="${escape(id)}" aria-label="${escape(title)}"><strong>${escape(title)}</strong>${paused.has(id) ? ' · Resume' : ''}<small>${escape(descriptions[id] ?? '')}</small></button></li>`
  );
  return `<section><h2>Mobile releases</h2><p>Choose a task. Connect to GitHub to restore saved progress on this host.</p>
    <ul>${choices.join('')}</ul></section>
    <small>Finishing a task or cancelling closes this private session. Saved drafts remain on this host.</small>`;
}
export function dashboard(): Tool {
  const paused = new Map<string, Tool>();
  let active: Tool | undefined;
  return {
    get title() {
      return active?.title ?? 'Workspace tools';
    },
    get active() {
      return Boolean(active);
    },
    view: () => (active ? active.view() : menu(paused)),
    async submit(data) {
      if (active && data.has('_menu')) {
        active.pause?.(data);
        active = undefined;
        return {
          html: '<p role="status">Paused. Choose Resume to continue. No release changes were requested.</p>',
        };
      }
      if (active) return active.submit(data);
      const id = field(data, 'tool');
      const entry = mobile.find(([key]) => key === id);
      if (!entry) throw new SetupError('Choose a mobile release task.');
      active = paused.get(id) ?? (await entry[2]());
      paused.set(id, active);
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
