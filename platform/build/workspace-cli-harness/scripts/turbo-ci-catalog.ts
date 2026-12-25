import { MAX_CONTRACT_PARTS, MAX_SPEC_PARTS } from './test-parts';
import { workspace } from './workspace-tools';

export const RELEASE_JOURNEY_TASKS = workspace.verification.releaseJourneys;
export const RELEASE_JOURNEY_PARTS = RELEASE_JOURNEY_TASKS.length;
export const STORYBOOK_GENERAL_PARTS = 12;
export const STORYBOOK_JOURNEY_PARTS = 2;
export const STORYBOOK_PARTS =
  STORYBOOK_GENERAL_PARTS + STORYBOOK_JOURNEY_PARTS;
export const STORYBOOK_TASKS = Array.from(
  { length: STORYBOOK_PARTS },
  (_, part) => `@product/storybook-harness#ci:storybook:${String(part)}`
);
export const MAIN_VERIFY_TASKS = [
  ...workspace.verification.root,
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
  ...workspace.verification.beforeJourneys,
  ...RELEASE_JOURNEY_TASKS,
  ...workspace.verification.packages,
  '@platform/workspace-cli-harness#verify:actionlint',
  ...workspace.verification.identity,
  '@platform/workspace-cli-harness#verify:secrets',
  '@platform/workspace-cli-harness#verify:workflow-security',
  '@platform/workspace-cli-harness#verify:holdouts',
  'verify:board-contract',
] as const;
