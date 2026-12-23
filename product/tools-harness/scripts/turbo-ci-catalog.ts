import { MAX_CONTRACT_PARTS, MAX_SPEC_PARTS } from './spec-constants';

export const RELEASE_JOURNEY_PARTS = 3;
export const RELEASE_JOURNEY_TASKS = Array.from(
  { length: RELEASE_JOURNEY_PARTS },
  (_, part) => `@apps/product#test:release-journeys:${String(part)}`
);
export const STORYBOOK_GENERAL_PARTS = 12;
export const STORYBOOK_JOURNEY_PARTS = 2;
export const STORYBOOK_PARTS =
  STORYBOOK_GENERAL_PARTS + STORYBOOK_JOURNEY_PARTS;
export const STORYBOOK_TASKS = Array.from(
  { length: STORYBOOK_PARTS },
  (_, part) => `@platform/ui-harness#ci:storybook:${String(part)}`
);
export const MAIN_VERIFY_TASKS = [
  '@product/tools-harness#verify:root-lint',
  '@product/tools-harness#ci:syncpack',
  '@product/tools-harness#ci:audit',
  '@product/tools-harness#ci:i18n',
  '@product/tools-harness#ci:agent-commands',
  '@product/tools-harness#ci:workspace-lifecycle',
  '@product/infra-server#verify:repository-policy',
  '@product/tools-harness#ci:cache-hygiene',
  '@product/tools-harness#ci:package-names',
  '@product/tools-harness#ci:technology-footprint',
  '@product/tools-harness#ci:goals',
  '@product/tools-harness#ci:specs',
  '@product/tools-harness#ci:conformance',
  '@product/tools-harness#ci:spec-ownership',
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
  '@apps/product#verify:worker-retirement',
  ...RELEASE_JOURNEY_TASKS,
  '@apps/product#verify:bundle-budget',
  '@apps/product#verify:worker-bundle',
  '@apps/product#verify:rendered-worker',
  '@product/runtime-server#verify:schema-evolution',
  '@product/tools-harness#verify:actionlint',
  '@product/tools-harness#verify:brand-policy',
  '@product/tools-harness#verify:rebrand',
  '@product/tools-harness#verify:secrets',
  '@product/tools-harness#verify:workflow-security',
  '@product/tools-harness#verify:holdouts',
  'verify:board-contract',
] as const;
