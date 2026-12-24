import { MAX_CONTRACT_PARTS, MAX_SPEC_PARTS } from './spec-constants';

export const RELEASE_JOURNEY_PARTS = 3;
export const RELEASE_JOURNEY_TASKS = Array.from(
  { length: RELEASE_JOURNEY_PARTS },
  (_, part) => `@apps/stack#test:release-journeys:${String(part)}`
);
export const STORYBOOK_GENERAL_PARTS = 12;
export const STORYBOOK_JOURNEY_PARTS = 2;
export const STORYBOOK_PARTS =
  STORYBOOK_GENERAL_PARTS + STORYBOOK_JOURNEY_PARTS;
export const STORYBOOK_TASKS = Array.from(
  { length: STORYBOOK_PARTS },
  (_, part) => `@product/storybook-harness#ci:storybook:${String(part)}`
);
export const MAIN_VERIFY_TASKS = [
  '@platform/workspace-cli-harness#verify:root-lint',
  '@platform/workspace-cli-harness#ci:syncpack',
  '@platform/workspace-cli-harness#ci:audit',
  '@platform/workspace-cli-harness#ci:i18n',
  '@platform/workspace-cli-harness#ci:agent-commands',
  '@platform/workspace-cli-harness#ci:workspace-lifecycle',
  '@product/infra-server#verify:repository-policy',
  '@platform/workspace-cli-harness#ci:cache-hygiene',
  '@platform/workspace-cli-harness#ci:package-names',
  '@platform/workspace-cli-harness#ci:technology-footprint',
  '@platform/workspace-cli-harness#ci:goals',
  '@platform/workspace-cli-harness#ci:specs',
  '@platform/workspace-cli-harness#ci:conformance',
  '@platform/workspace-cli-harness#ci:spec-ownership',
  ...STORYBOOK_TASKS,
  'tc',
  'lint',
  'test',
  'test:contract',
  'test:contract:render',
  ...Array.from(
    { length: MAX_CONTRACT_PARTS },
    (_, index) => `test:contract:${String(index)}`
  ),
  ...Array.from(
    { length: MAX_SPEC_PARTS },
    (_, index) => `test:spec:${String(index)}`
  ),
  'test:unit:1',
  'test:unit:2',
  'test:unit:3',
  'test:unit:4',
  '@apps/stack#verify:worker-retirement',
  ...RELEASE_JOURNEY_TASKS,
  '@apps/stack#verify:bundle-budget',
  '@apps/stack#verify:worker-bundle',
  '@apps/stack#verify:rendered-worker',
  '@product/app-shell-server#verify:schema-evolution',
  '@platform/workspace-cli-harness#verify:actionlint',
  '@platform/workspace-cli-harness#verify:brand-policy',
  '@platform/workspace-cli-harness#verify:rebrand',
  '@platform/workspace-cli-harness#verify:secrets',
  '@platform/workspace-cli-harness#verify:workflow-security',
  '@platform/workspace-cli-harness#verify:holdouts',
  'verify:board-contract',
] as const;
