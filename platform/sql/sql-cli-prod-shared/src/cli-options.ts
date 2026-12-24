import {
  PROD_SQL_ENVIRONMENT,
  PROD_SQL_RUNNER_SECRET,
  PROD_SQL_WORKFLOW,
} from './client';
import {
  PROD_SQL_DEFAULT_ROWS,
  PROD_SQL_MAX_ROWS,
  PROD_SQL_STATEMENT_TIMEOUT_MS,
} from './protocol';

export const PROD_SQL_HELP = `bun prod:sql [options] "<one SQL statement>"

Read the production database. Writes are impossible: the query runs
as the SELECT-only obs_read role, the runner refuses any role that can
write, the transaction is READ ONLY and always rolled back, only one
statement is accepted, and it stops after ${PROD_SQL_STATEMENT_TIMEOUT_MS / 1000}s.

Who can run it: anyone whose gh login can push to this repository.
The query runs in the ${PROD_SQL_WORKFLOW} workflow on main. The SQL is
encrypted to the runner and the rows to a key that exists only in this
process, so neither appears in the public Actions logs or artifacts.

Options
  --max-rows N         rows to return, 1-${PROD_SQL_MAX_ROWS} (default ${PROD_SQL_DEFAULT_ROWS})
  --json               print the result as JSON instead of a table
  --rotate-runner-key  replace the runner key pair: stores the private key
                       in the ${PROD_SQL_ENVIRONMENT} environment secret
                       ${PROD_SQL_RUNNER_SECRET} and prints the public key
                       to commit in platform/sql/sql-cli-prod-shared/src/runner-key.ts

Example
  bun prod:sql "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"`;

export type ProdSqlOptions = {
  readonly sql: string | undefined;
  readonly maxRows: number | undefined;
  readonly json: boolean;
  readonly rotate: boolean;
  readonly help: boolean;
};

const FLAGS: Readonly<Record<string, 'json' | 'rotate' | 'help'>> = {
  '--json': 'json',
  '--rotate-runner-key': 'rotate',
  '--help': 'help',
  '-h': 'help',
};

function maxRowsValue(argv: readonly string[], index: number) {
  const arg = argv[index] ?? '';
  if (arg.startsWith('--max-rows='))
    return { value: Number(arg.slice('--max-rows='.length)), consumed: 0 };
  return { value: Number(argv[index + 1]), consumed: 1 };
}

export function parseProdSqlOptions(argv: readonly string[]): ProdSqlOptions {
  const words: string[] = [];
  const flags = new Set<string>();
  let maxRows: number | undefined;
  let skip = 0;
  for (const [index, arg] of argv.entries()) {
    if (skip > 0) {
      skip -= 1;
      continue;
    }
    const flag = FLAGS[arg];
    if (flag !== undefined) flags.add(flag);
    else if (arg === '--max-rows' || arg.startsWith('--max-rows=')) {
      const parsed = maxRowsValue(argv, index);
      maxRows = parsed.value;
      skip = parsed.consumed;
    } else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else words.push(arg);
  }
  return {
    sql: words.length > 0 ? words.join(' ') : undefined,
    maxRows,
    json: flags.has('json'),
    rotate: flags.has('rotate'),
    help: flags.has('help'),
  };
}
