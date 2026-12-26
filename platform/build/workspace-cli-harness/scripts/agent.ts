// @io-wall-ok process filesystem clock

import { existsSync } from 'node:fs';
import { check, diff, types } from './agent-check';
import { safePath, search } from './agent-files';
import {
  type Options,
  options,
  type Report,
  render,
  run,
} from './agent-output';
import { runLocalCommand } from './local-verify-command';
import { workspace } from './workspace-tools';

const help = `bun agent COMMAND [query] [options]
scope --path workspace-or-file              owner, local issue overlaps, consumers
map [topic] [--dep name] [--symbol name]    workspaces or modules
inspect Name [--path file]                   signature + references + callers in one program
symbol | signature | refs | callers | implementations Name [--path file]
imports | exports | deps | impact | tests file
context topic [--tests] [--docs]            ranked snippets
search text [--ast]                         rg literal or ast-grep pattern
check [--path workspace | --full]            changed owners or release
check --tests --path file                    focused Bun tests
types                                        one type check across packages
fix [--path pkg] [--lint] [--check | --write] deterministic refactoring passes
diff | doctor | stats | bench
metrics --session ID [--outcome success|failure]  local stats for commands with --session ID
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
    ...workspace.requiredFiles,
  ]) {
    const ok = existsSync(path);
    if (!ok) code = 1;
    rows.push(path + (ok ? ' present' : ' missing (see setup)'));
  }
  return { rows, code };
}

async function dispatchStatic(o: Options): Promise<Report | undefined> {
  if (o.cmd === 'help') return { rows: help.split('\n') };
  if (o.cmd === 'doctor') return doctor();
  if (o.cmd === 'search') return search(o);
  if (o.cmd === 'check')
    return o.full || o.tests ? check(o) : runLocalCommand(() => check(o));
  if (o.cmd === 'types') return runLocalCommand(async () => types(o));
  if (o.cmd === 'diff') return diff();
  if (o.cmd === 'run') return run(o.argv, o);
  return undefined;
}

async function dispatch(o: Options): Promise<Report> {
  if (o.path) o.path = safePath(o.path);
  const direct = await dispatchStatic(o);
  if (direct !== undefined) return direct;
  if (o.cmd === 'scope') return (await import('./agent-scope')).scope(o.path);
  if (o.cmd === 'metrics') return (await import('./agent-metrics')).metrics(o);
  if (o.cmd === 'bench') return (await import('./agent-bench')).benchmark(o);
  if (o.cmd === 'fix')
    return runLocalCommand(async () => (await import('./refactor-cli')).fix(o));
  return (await import('./agent-query')).query(o);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const started = performance.now();
  try {
    const o = options(args);
    const track = o.session !== undefined && o.cmd !== 'metrics';
    const record = track
      ? (await import('./agent-metrics')).recorder(o)
      : undefined;
    const result = await dispatch(o);
    const output = render(result, o);
    process.stdout.write(output);
    record?.(
      performance.now() - started,
      Buffer.byteLength(output),
      result.code ?? 0
    );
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
