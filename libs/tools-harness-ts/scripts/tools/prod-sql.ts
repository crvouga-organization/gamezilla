import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function prodSql(form: FormData) {
  const sql = field(form, 'sql');
  const maxRows = field(form, 'maxRows');
  if (sql === '') throw new SetupError('Give one SQL statement to run.');
  if (maxRows !== '' && !/^\d{1,5}$/.test(maxRows))
    throw new SetupError('Give max rows as a whole number.');
  return [
    'bun',
    'pkgs/observability-cli-server-ts/src/prod-sql-io.ts',
    '--json',
    ...(maxRows === '' ? [] : ['--max-rows', maxRows]),
    sql,
  ];
}
export default report(
  'Production SQL',
  'Read the production database with one SELECT-only statement.',
  prodSql,
  {
    agent: {
      inputs: { sql: 'string', maxRows: 'integer' },
      required: ['sql'],
      readOnlyScope:
        'Production database through the SELECT-only obs_read role, in a read-only transaction that is always rolled back.',
      notes:
        'One statement, 30 s limit, default 1000 rows (max 20000). Needs a gh login that can push to this repository; takes about a minute. Results are encrypted end to end and never appear in Actions logs.',
    },
    reportExit: true,
  }
);
