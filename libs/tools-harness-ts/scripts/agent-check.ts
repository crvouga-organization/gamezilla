import {
  changed,
  git,
  inventory,
  isSource,
  owner,
  workspaces,
} from './agent-files';
import { type Options, type Report, run } from './agent-output';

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
      'libs/tools-harness-ts/scripts/sync-agent-commands.ts',
      '--check',
    ]);
  if (!code && affected.has(''))
    code = step([
      'bun',
      'libs/tools-harness-ts/scripts/lint-package.ts',
      '--root',
    ]);
  return code;
}
export function check(o: Options): Report {
  if (o.full) return run(['bun', 'verify'], o);
  const files = inventory();
  const pending = changed();
  const targets = o.path ? [o.path] : pending;
  if (!targets.length)
    return { rows: ['Clean tree. Select --path or --full.'] };
  const rows: string[] = [];
  function step(args: string[], cwd = '.') {
    const result = run(args, o, cwd);
    rows.push(
      ...result.rows,
      `${cwd} ${args.slice(0, 3).join(' ')}: ${result.note ?? ''}`
    );
    return result.code ?? 0;
  }
  const affected = new Set(targets.map(owner));
  const work = workspaces(files).filter((w) => affected.has(w.dir));
  let code = preflight(step, targets, files, affected);
  for (const { dir, scripts } of work) {
    for (const task of ['tc', 'test', 'lint']) {
      if (code || !scripts[task]) continue;
      code = step(['bun', 'run', task], dir);
    }
  }
  if (!code && work.length < [...affected].filter(Boolean).length)
    throw new Error('Unknown workspace. Inspect changes and run --full');
  return {
    rows,
    code,
    note: 'Owner scope only. Check impact for consumers or use --full.',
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
