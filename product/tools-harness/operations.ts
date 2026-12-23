import type { AgentTool } from '@platform/os-server/tool-form';

const operations = {
  ads: async () => (await import('./scripts/google-ads-setup')).googleAdsTool(),
  ios: async () => (await import('./scripts/mobile-release-setup')).iosTool(),
  android: async () =>
    (await import('./scripts/mobile-setup/android')).androidTool(),
  links: async () => (await import('./scripts/mobile-setup/links')).linksTool(),
  'mobile:status': async () =>
    (await import('./scripts/tools/reports')).mobileReadiness(),
  obs: async () => (await import('./scripts/tool-traces')).observationTool(),
  alerts: async () => (await import('./scripts/tools/alerts')).default(),
  health: async () =>
    (await import('./scripts/tools/reports')).productionDiagnostics(),
  'prod:sql': async () => (await import('./scripts/tools/prod-sql')).default(),
  feedback: async () => (await import('./scripts/tools/feedback')).default(),
  'billing:feedback': async () =>
    (await import('./scripts/tools/billing')).default(),
  gh: async () => (await import('./scripts/open-actions')).default(),
  'git:hygiene': async () =>
    (await import('./scripts/tools/reports')).branchReview(),
  'cache:explain': async () =>
    (await import('./scripts/tools/cache')).default(),
  'infra:map': async () =>
    (await import('./scripts/tools/reports')).infrastructureMap(),
  'deps:unused': async () =>
    (await import('./scripts/tools/reports')).unusedDependencies(),
  'verify:coverage': async () =>
    (await import('./scripts/tools/reports')).testCoverage(),
  'deps:cycles': async () =>
    (await import('./scripts/tools/reports')).runtimeCycles(),
  'deps:graph': async () =>
    (await import('./scripts/tools/dependencies')).default(),
  'ci:stats': async () => (await import('./scripts/tools/stats')).default(),
  proof: async () =>
    (await import('./scripts/tools/reports')).verificationEvidence(),
  conformance: async () =>
    (await import('./scripts/tools/reports')).conformance(),
  'p10:coverage': async () =>
    (await import('./scripts/tools/reports')).engineeringRules(),
  cloc: async () => (await import('./scripts/tools/lines')).default(),
} satisfies Record<string, () => Promise<AgentTool>>;

export function startWorkspaceTool(
  id: keyof typeof operations
): Promise<AgentTool> {
  return operations[id]();
}

export { agentRequest } from './scripts/tool-agent';
