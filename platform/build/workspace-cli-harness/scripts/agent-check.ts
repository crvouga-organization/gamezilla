import {
  changed,
  git,
  inventory,
  isSource,
  owner,
  workspaces,
} from './agent-files';
import { type Options, type Report, run } from './agent-output';

const variants = 'generate:feature-variants';

function preflight(
  step: (args: string[]) => number,
  targets: string[],
  files: string[],
  affected: Set<string>
) {
  let code = step(['git', 'diff', '--check', 'HEAD']);
  const ts = targets.filter((p) => isSource(p) && files.includes(p));
  if (!code && ts.length)
    code = step([
      'node_modules/.bin/biome',
      'check',
      '--error-on-warnings',
      ...ts,
    ]);
  if (!code && affected.has(''))
    code = step([
      'bun',
      'run',
      'platform/build/workspace-cli-harness/scripts/sync-agent-commands.ts',
      '--check',
    ]);
  if (!code && affected.has(''))
    code = step([
      'bun',
      'platform/build/workspace-cli-harness/scripts/lint-package.ts',
      '--root',
    ]);
  return code;
}
async function focused(o: Options, files: string[]): Promise<Report> {
  const path = o.path;
  if (!path || !files.includes(path) || !isSource(path))
    throw new Error('check --tests requires --path <source file>');
  const { graph, traverse } = await import('./agent-graph');
  const { testFile } = await import('./agent-context');
  const dir = owner(path);
  if (!dir) throw new Error('Select a workspace source file');
  const paths = testFile.test(path)
    ? [path]
    : [...traverse(graph(files).reverse, path, o.depth).keys()];
  const tests = paths
    .filter((p) => owner(p) === dir && testFile.test(p))
    .map((p) => '.' + p.slice(dir.length));
  if (!tests.length)
    return { code: 1, rows: ['No inferred tests. Run check --path ' + dir] };
  return runFocused(o, files, dir, tests);
}

function runFocused(o: Options, files: string[], dir: string, tests: string[]) {
  const [workspace] = workspaces(
    files.filter((p) => p === dir + '/package.json')
  );
  const generated = workspace?.scripts[variants]
    ? run(['bun', 'run', variants], o, dir)
    : undefined;
  if (generated?.code) return generated;
  const result = run(['bun', 'test', ...tests], o, dir);
  return {
    ...result,
    rows: [...result.rows, ...(generated?.rows ?? [])],
    note:
      (generated?.note ? variants + ' ' + generated.note + ' ' : '') +
      (result.note ?? '') +
      ' Focused Bun tests only, depth ' +
      o.depth +
      ' in ' +
      dir,
  };
}
export async function check(o: Options): Promise<Report> {
  if (o.full) return run(['bun', 'verify'], o);
  const files = inventory();
  if (o.tests) return focused(o, files);
  return owners(o, files);
}
export function types(o: Options): Report {
  const result = run(
    [
      'bun',
      'platform/build/workspace-cli-harness/scripts/type-batch.ts',
      '--all',
    ],
    o
  );
  return {
    ...result,
    note:
      (result.note ?? '') +
      ' Packages with their own compiler options need check --path.',
  };
}
function owners(o: Options, files: string[]) {
  const targets = o.path ? [o.path] : changed();
  if (!targets.length)
    return { rows: ['Clean tree. Select --path or --full.'] };
  const summaries: string[] = [];
  const details: string[] = [];
  const failures: string[] = [];
  function step(args: string[], cwd = '.') {
    const result = run(args, o, cwd);
    const label =
      cwd + ' ' + args.slice(0, 3).join(' ') + ' ' + (result.note ?? '');
    summaries.push(label);
    const section = result.code ? failures : details;
    for (const row of result.rows) section.push(row);
    return result.code ?? 0;
  }
  const affected = new Set(targets.map(owner));
  const work = workspaces(files).filter((w) => affected.has(w.dir));
  let code = preflight(step, targets, files, affected);
  for (const { dir, scripts } of work) {
    for (const task of ['tc', variants, 'test', 'lint']) {
      if (code || !scripts[task]) continue;
      code = step(['bun', 'run', task], dir);
    }
  }
  if (!code && work.length < [...affected].filter(Boolean).length)
    throw new Error('Unknown workspace. Inspect changes and run --full');
  return {
    rows: [...summaries, ...failures, ...details],
    code,
    note: 'Owner scope only. Run types for consumers or use --full.',
  };
}

export function diff() {
  const rows = git('status', '--short', '--untracked-files=all')
    .trimEnd()
    .split('\n')
    .filter(Boolean);
  return {
    rows: [
      ...rows,
      ...git('diff', '--shortstat', 'HEAD').trim().split('\n').filter(Boolean),
    ],
  };
}
