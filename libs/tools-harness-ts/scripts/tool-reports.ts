// @io-wall-ok filesystem
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, field, SetupError } from '@pkgs/os-server-ts/setup-web';
import { renderReport } from './tool-output';
import { observationTool } from './tool-traces';

const harness = 'libs/tools-harness-ts/scripts/';
const repo = PRODUCT.external.sourceRepository;
const actionsUrl = 'https://github.com/' + escape(repo) + '/actions';
const packageField =
  '<label>Workspace package<input name="pkg" placeholder="@pkgs/os-server-ts"></label>';
function packageName(form: FormData) {
  const name = field(form, 'pkg');
  if (name && !/^@(libs|pkgs|apps)\/[a-z0-9-]+$/.test(name))
    throw new SetupError('Use the full package name including its scope.');
  return name;
}
function billing(form: FormData) {
  const from = field(form, 'from') + 'Z';
  const until = field(form, 'until') + 'Z';
  const cursor = field(form, 'cursor');
  if (
    !(Date.parse(from) < Date.parse(until)) ||
    (cursor && !/^[\w-]{1,100}$/.test(cursor))
  )
    throw new SetupError('Check the UTC dates and optional page cursor.');
  return [
    'bun',
    'libs/billing-server-ts/scripts/cancellation-feedback-report.ts',
    from,
    until,
    ...(cursor ? [cursor] : []),
  ];
}
function feedback(data: FormData) {
  const id = field(data, 'id');
  if (id && !/^[a-zA-Z0-9-]{1,100}$/.test(id))
    throw new SetupError('Check the report ID.');
  return [
    'bun',
    'pkgs/feedback-server-ts/scripts/reports.ts',
    ...(id ? ['--inspect', id] : ['--list']),
  ];
}
function stats(form: FormData) {
  const days = Number(field(form, 'days'));
  if (!Number.isInteger(days) || days < 1 || days > 30)
    throw new SetupError('Choose between one and 30 days.');
  return [
    'bun',
    harness + 'ci-stats.ts',
    '--days',
    String(days),
    ...(form.has('online') ? [] : ['--no-github']),
  ];
}
function dependencies(form: FormData) {
  const pkg = packageName(form);
  const scope = field(form, 'scope');
  if (!['src', 'declared', 'all'].includes(scope))
    throw new SetupError('Choose an import scope.');
  return [
    'bun',
    harness + 'render-package-deps-graph.ts',
    ...(pkg ? ['--package', pkg] : ['--summary']),
    ...(scope === 'src' ? [] : ['--' + scope]),
  ];
}
function cache(form: FormData) {
  const pkg = packageName(form);
  if (!pkg) throw new SetupError('Choose a workspace package.');
  return ['bun', harness + 'verify-cache-hygiene.ts', '--explain', pkg];
}
function report(
  title: string,
  description: string,
  args: (form: FormData) => string[],
  file?: string
) {
  return () => ({
    title,
    view: () => description + '<button>View report</button>',
    async submit(form: FormData) {
      const argv = args(form);
      const output = await command(argv, {
        env: { NO_COLOR: '1' },
        ...(argv[1]?.endsWith('conformance-report.ts') ||
        argv[2] === 'production-diagnostics'
          ? { reportExit: true }
          : {}),
        failure:
          'Could not run ' +
          title +
          '. Check the selected inputs, installed tools and host access.',
      });
      const result = file ? await Bun.file(file).text() : output;
      return { done: true, html: renderReport(result) };
    },
  });
}

export const reports = {
  obs: observationTool,
  actions: () => ({
    title: 'GitHub Actions',
    view: () =>
      '<p><a href="' +
      actionsUrl +
      '" target="_blank">Open ' +
      escape(repo) +
      ' workflows</a></p><button>Finish</button>',
    async submit() {
      return {
        done: true,
        html: '<a href="' + actionsUrl + '">GitHub Actions</a>',
      };
    },
  }),
  mobile: report(
    'Mobile readiness',
    '<p>Check signing configuration and protected environments with the host GitHub account.</p>',
    () => ['bun', harness + 'mobile-release-status.ts', '--no-fail']
  ),
  alerts: report(
    'Open alerts',
    '<label>Environment<select name="env"><option value="">All environments</option><option>prd</option><option>dev</option></select></label>',
    (form) => [
      'bun',
      'libs/observability-server-ts/scripts/alerts.ts',
      ...(['prd', 'dev'].includes(field(form, 'env'))
        ? ['--env', field(form, 'env')]
        : []),
    ]
  ),
  health: report(
    'Production diagnostics',
    '<p>Read production observability data using the configured host credentials.</p>',
    () => [
      'bun',
      'libs/secrets-server-ts/scripts/obs.ts',
      'production-diagnostics',
    ]
  ),
  feedback: report(
    'Bug reports',
    '<label>Report ID<input name="id" placeholder="Leave blank to list reports"></label>',
    feedback
  ),
  billing: report(
    'Cancellation feedback',
    '<p>Uses the database configured on this host. Up to 100 results.</p><label>From UTC<input name="from" type="datetime-local" required></label><label>Until UTC<input name="until" type="datetime-local" required></label><label>Optional previous page cursor<input name="cursor"></label>',
    billing
  ),
  stats: report(
    'CI statistics',
    '<label>Days<input type="number" min="1" max="30" name="days" value="7" required></label><label><input type="checkbox" name="online">Include GitHub history using API quota</label>',
    stats,
    '.cache/ci-stats/CI_STATS.md'
  ),
  branches: report(
    'Branch review',
    '<p>Fetch and prune remote tracking references, then preview local cleanup. No local branches are deleted.</p>',
    () => ['bun', harness + 'git-hygiene.ts']
  ),
  cache: report('Cache impact', packageField, cache),
  dependencies: report(
    'Package dependencies',
    packageField +
      '<label>Scope<select name="scope"><option value="src">Source imports</option><option value="declared">Declared dependencies</option><option value="all">All imports</option></select></label><p>Leave the package blank for a workspace summary.</p>',
    dependencies
  ),
  proof: report(
    'Verification evidence',
    '<p>Collect current evidence against origin/main.</p>',
    () => ['bun', harness + 'proof-bundle.ts'],
    '.cache/proof/manifest.json'
  ),
  coverage: report(
    'Engineering rules',
    '<p>Measure repository rule coverage.</p>',
    () => ['bun', harness + 'p10-coverage.ts', '--measure']
  ),
  conformance: report(
    'Conformance',
    '<p>Compare existing evidence with current specifications.</p>',
    () => ['bun', harness + 'conformance-report.ts']
  ),
  infra: report(
    'Infrastructure map',
    '<p>Review delivery workflows, services and infrastructure connections.</p>',
    () => [
      'bun',
      'libs/infra-shared-ts/scripts/render-infra-map.ts',
      '--overview',
    ]
  ),
  cycles: report(
    'Runtime cycles',
    '<p>Check the runtime import graph for cycles.</p>',
    () => ['bun', harness + 'verify-runtime-cycles.ts']
  ),
  lines: report(
    'Lines of code',
    '<p>Count tracked source files by language with cloc.</p>',
    () => ['cloc', '--vcs=git', '--quiet', '.']
  ),
};
