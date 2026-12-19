// @io-wall-ok process filesystem
import { existsSync } from 'node:fs';
import { check, diff } from './agent-check';
import { safePath, search } from './agent-files';
import {
  type Options,
  options,
  type Report,
  render,
  run,
} from './agent-output';

const help = `bun agent COMMAND [query] [options]
map [topic] [--dep name] [--symbol name]    workspaces or modules
symbol | signature | refs | callers | implementations Name [--path file]
imports | exports | deps | impact | tests file
context topic [--tests] [--docs]            ranked snippets
search text [--ast]                         rg literal or ast-grep pattern
check [--path workspace | --full]            changed owners or release
check --tests --path file                    focused Bun tests
diff | doctor | stats | bench
run [options] -- executable args...          bounded local command
--path PATH --depth 3 --limit 30 --offset 0 --bytes 8192 --tokens N
--json --verbose --raw (unbounded) --timeout 120000 (child ms)
Guide: docs/AGENT.md`;

function doctor(): Report {
  const rows: string[] = [];
  let code = 0;
  for (const tool of [
    'bun',
    'git',
    'rg',
    'ast-grep',
    'node_modules/.bin/tsc',
    'node_modules/.bin/biome',
  ]) {
    if (!Bun.which(tool)) {
      rows.push('missing ' + tool);
      code = 1;
      continue;
    }
    const p = Bun.spawnSync([tool, '--version']);
    if (p.exitCode) code = 1;
    rows.push(tool + ' ' + p.stdout.toString().split('\n')[0]);
  }
  for (const path of [
    'node_modules/typescript/package.json',
    'libs/product-identity/product-identity.json',
  ]) {
    const ok = existsSync(path);
    if (!ok) code = 1;
    rows.push(path + (ok ? ' present' : ' missing (see setup)'));
  }
  return { rows, code };
}

async function dispatch(o: Options): Promise<Report> {
  if (o.path) o.path = safePath(o.path);
  switch (o.cmd) {
    case 'bench':
      return (await import('./agent-bench')).benchmark(o);
    case 'help':
      return { rows: help.split('\n') };
    case 'doctor':
      return doctor();
    case 'search':
      return search(o);
    case 'check':
      return check(o);
    case 'diff':
      return diff();
    case 'run':
      return run(o.argv, o);
    default:
      return (await import('./agent-query')).query(o);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  try {
    const o = options(args);
    const result = await dispatch(o);
    process.stdout.write(render(result, o));
    process.exitCode = result.code ?? 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Query failed';
    process.stderr.write(
      (args.includes('--json')
        ? JSON.stringify({ code: 2, error: message.slice(0, 512) })
        : message.slice(0, 512)) + '\n'
    );
    process.exitCode = 2;
  }
}
