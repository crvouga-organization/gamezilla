// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WALK_LIMIT } from './bounded-walk';
import {
  arrayOf,
  isBoolean,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
  recordOf,
} from './checked-shape';
import { MAX_CONTRACT_PARTS, MAX_SPEC_PARTS } from './spec-constants';
import { RELEASE_JOURNEY_TASKS } from './turbo-ci-run';
import { readTurboTasks } from './turbo-config';

const REPO_ROOT = join(import.meta.dirname, '../../..');

const TASK_TABLE = recordOf(
  objectOf({
    dependsOn: optional(arrayOf(isString)),
    cache: optional(isBoolean),
    inputs: optional(arrayOf(isString)),
    outputs: optional(arrayOf(isString)),
    env: optional(arrayOf(isString)),
  })
);
export const PACKAGE_SCRIPTS = objectOf({ scripts: recordOf(isString) });
export const PACKAGE_TURBO = objectOf({ tasks: TASK_TABLE });
export const SPEC_MANIFEST = objectOf({
  specParts: isSafeInteger,
  scripts: optional(recordOf(isString)),
});
export const SPEC_FINGERPRINT = objectOf({ files: recordOf(isString) });

type Tasks = Readonly<
  Record<
    string,
    Readonly<{
      dependsOn?: readonly string[];
      cache?: boolean;
      inputs?: readonly string[];
      outputs?: readonly string[];
      env?: readonly string[];
    }>
  >
>;

export function readText(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

export function loadTasks(): Tasks {
  return readTurboTasks(REPO_ROOT);
}

export function loadRootScripts(): Readonly<Record<string, string>> {
  return parseChecked(PACKAGE_SCRIPTS, readText('package.json'), 'package.json')
    .scripts;
}

export const SPEC_PART_TASKS = Array.from(
  { length: MAX_SPEC_PARTS },
  (_, index) => `test:spec:${String(index)}`
);

export const VERIFY_LEAVES = [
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
  '@platform/ui-harness#ci:storybook:0',
  '@platform/ui-harness#ci:storybook:1',
  '@platform/ui-harness#ci:storybook:2',
  '@platform/ui-harness#ci:storybook:3',
  '@platform/ui-harness#ci:storybook:4',
  '@platform/ui-harness#ci:storybook:5',
  '@platform/ui-harness#ci:storybook:6',
  '@platform/ui-harness#ci:storybook:7',
  '@platform/ui-harness#ci:storybook:8',
  '@platform/ui-harness#ci:storybook:9',
  '@platform/ui-harness#ci:storybook:10',
  '@platform/ui-harness#ci:storybook:11',
  '@platform/ui-harness#ci:storybook:12',
  '@platform/ui-harness#ci:storybook:13',
  'tc',
  'lint',
  'test',
  'test:contract',
  'test:contract:render',
  ...Array.from(
    { length: MAX_CONTRACT_PARTS },
    (_, index) => `test:contract:${String(index)}`
  ),
  ...SPEC_PART_TASKS,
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
];

export function configFor(
  tasks: Tasks,
  task: string
): Tasks[string] | undefined {
  const bare = task.startsWith('^') ? task.slice(1) : task;
  if (tasks[bare] !== undefined) return tasks[bare];
  const hash = bare.indexOf('#');
  return hash > 0 ? tasks[bare.slice(hash + 1)] : undefined;
}

export function reachableFromVerify(tasks: Tasks): ReadonlySet<string> {
  const seen = new Set<string>();
  const queue = [...VERIFY_LEAVES];
  for (let steps = 0; steps < WALK_LIMIT && queue.length > 0; steps++) {
    const task = queue.pop() ?? '';
    const bare = task.startsWith('^') ? task.slice(1) : task;
    if (seen.has(bare)) continue;
    seen.add(bare);
    const owner = bare.includes('#') ? bare.slice(0, bare.indexOf('#')) : '';
    queue.push(
      ...(configFor(tasks, bare)?.dependsOn ?? []).map((dep) =>
        owner !== '' && !dep.startsWith('^') && !dep.includes('#')
          ? `${owner}#${dep}`
          : dep
      )
    );
  }
  if (queue.length > 0)
    throw new RangeError('Verify reachability did not finish');
  return seen;
}

export const UNCACHED_VERIFY_TASKS: Readonly<Record<string, string>> = {
  '@platform/ui-harness#storybook:coverage':
    'gates with the first Storybook part in its shard; verify-storybook-stage.test.ts',
};

type CycleFrame =
  | { readonly task: string; readonly path: readonly string[] }
  | { readonly finish: string };

function rootDependencies(tasks: Tasks, task: string): string[] {
  return (tasks[task]?.dependsOn ?? []).flatMap((dep) => {
    if (dep.startsWith('^')) return [];
    const id = dep.includes('#') ? dep : `//#${dep}`;
    return tasks[id] !== undefined && id.startsWith('//#') ? [id] : [];
  });
}

function enterRootTask(
  tasks: Tasks,
  frame: { readonly task: string; readonly path: readonly string[] },
  cycles: string[][],
  done: ReadonlySet<string>
): CycleFrame[] {
  const at = frame.path.indexOf(frame.task);
  if (at >= 0) {
    cycles.push([...frame.path.slice(at), frame.task]);
    return [];
  }
  if (done.has(frame.task)) return [];
  const path = [...frame.path, frame.task];
  return [
    ...rootDependencies(tasks, frame.task).map((task) => ({ task, path })),
    { finish: frame.task },
  ];
}

export function rootTaskCycles(tasks: Tasks): string[][] {
  const roots = Object.keys(tasks).filter((task) => task.startsWith('//#'));
  const cycles: string[][] = [];
  const done = new Set<string>();
  const pending: CycleFrame[] = roots
    .map((task) => ({ task, path: [] }))
    .reverse();
  for (let steps = 0; steps < WALK_LIMIT; steps++) {
    const frame = pending.pop();
    if (frame === undefined) return cycles;
    if ('finish' in frame) {
      done.add(frame.finish);
      continue;
    }
    const entered = enterRootTask(tasks, frame, cycles, done);
    for (const child of [...entered].reverse()) pending.push(child);
  }
  throw new RangeError('root task cycle detection did not finish');
}
