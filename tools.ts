#!/usr/bin/env bun
// @io-wall-ok process
import { simulatorsTool } from './apps/product-ts/scripts/open-sims';
import { inspectionTool } from './libs/infra-server-ts/scripts/inspect';
import { seedTool } from './libs/secrets-server-ts/scripts/secrets-seed';
import { rotationTool } from './libs/secrets-server-ts/scripts/turbo-token-rotate';
import { workspaceTool } from './libs/secrets-server-ts/scripts/workspace-auth';
import { mobileSetup } from './libs/tools-harness-ts/scripts/mobile-release-setup';
import { reports } from './libs/tools-harness-ts/scripts/tool-reports';
import {
  escape,
  field,
  type Options,
  SetupError,
  serveSetup,
} from './pkgs/os-server-ts/src/setup-web';
import { postgresTool } from './pkgs/postgres-local-shared-ts/scripts/psql';

type Entry = readonly [string, string, () => Options | Promise<Options>];
async function secrets(env: string) {
  const tool = await seedTool(['--env', env]);
  if (!tool) throw new SetupError('Check the selected environment.');
  return tool;
}
const groups: Record<string, readonly Entry[]> = {
  'Mobile releases': [
    ['ios', 'TestFlight', () => mobileSetup(['ios'])],
    ['android', 'Android and Play', () => mobileSetup(['android'])],
    ['links', 'App links', () => mobileSetup(['links'])],
    ['mobile:status', 'Release readiness', reports.mobile],
  ],
  Operations: [
    ['obs', 'Explore traces', reports.obs],
    ['alerts', 'Open alerts', reports.alerts],
    ['health', 'Production diagnostics', reports.health],
    ['inspect', 'Inspect storage', inspectionTool],
    ['feedback', 'Bug reports', reports.feedback],
    ['billing:feedback', 'Cancellation feedback', reports.billing],
  ],
  Development: [
    ['psql', 'Local PostgreSQL', postgresTool],
    ['sims:open', 'Open simulators', simulatorsTool],
    ['gh', 'GitHub Actions', reports.actions],
    ['git:hygiene', 'Branch review', reports.branches],
    ['cache:explain', 'Cache impact', reports.cache],
  ],
  'Evidence and architecture': [
    ['infra:map', 'Infrastructure map', reports.infra],
    ['deps:cycles', 'Runtime cycles', reports.cycles],
    ['deps:graph', 'Package dependencies', reports.dependencies],
    ['ci:stats', 'CI statistics', reports.stats],
    ['proof', 'Verification evidence', reports.proof],
    ['conformance', 'Conformance', reports.conformance],
    ['p10:coverage', 'Engineering rules', reports.coverage],
    ['cloc', 'Lines of code', reports.lines],
  ],
  'Access and secrets': [
    ['workspace:auth', 'Workspace access', workspaceTool],
    ['secrets:seed', 'Development secrets', () => secrets('dev')],
    ['secrets:prd', 'Production secrets', () => secrets('prd')],
    ['secrets:turbo-token', 'Remote cache token', rotationTool],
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
          '</h2>' +
          entries
            .map(
              ([id, label]) =>
                '<button class="outline" name="tool" value="' +
                escape(id) +
                '">' +
                escape(label) +
                '</button>'
            )
            .join(' ') +
          '</section>'
      )
      .join('')
  );
}
export function dashboard(): Options {
  let active: Options | undefined;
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
if (import.meta.main) {
  const id = process.argv[2];
  await serveSetup(id ? await selectTool(id) : dashboard());
}
