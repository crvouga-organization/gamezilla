import type { FactoryConfig } from '../src/factory-config';

const MINUTE = 60_000;

export const config: FactoryConfig = {
  command: 'factory',
  notes: 'Notes for this repository.',
  allow: (path) => /^docs\/[\w./-]+\.md$/.test(path),
  schedule: {
    pipeline: 'factory',
    periodic: [{ pipeline: 'checks', intervalMs: 15 * MINUTE }],
  },
  searchRoots: ['docs'],
  github: {
    trunk: 'main',
    branchPrefix: 'factory/issue-',
    labels: {
      ready: 'agent-ready',
      triage: 'triage',
      paused: 'factory-paused',
      held: 'do-not-merge',
      generated: 'agent-generated',
      keepsOpen: 'keep-open',
      attempt: 'attempt-',
      blocked: ['claimed'],
      priority: [['bug']],
    },
    workflows: { factory: 'factory.yml', checks: 'checks.yml' },
    recoveryTitle: undefined,
    enabledVariable: 'FACTORY_ENABLED',
    shownVariables: ['FACTORY_'],
    pauseNote: 'Close this issue to resume.',
  },
  agent: {
    readable: () => true,
    needsTest: () => false,
    isTest: () => false,
    testFile: '.test.ts',
    guideFile: undefined,
    findExample: 'example',
    runExample: 'run-tests',
    checks: 'the checks',
    scope: 'You may edit docs.',
    conventions: 'Keep it short.',
  },
  sandbox: {
    image: 'box',
    dockerfile: 'FROM scratch',
    format: () => undefined,
    checks: () => [],
  },
};
