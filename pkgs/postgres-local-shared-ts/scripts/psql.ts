// @io-wall-ok process

import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  POSTGRES_DATABASE,
  POSTGRES_PASSWORD,
  POSTGRES_PORT,
  POSTGRES_USER,
} from '@pkgs/postgres-local-shared-ts/ports';

export async function queryLocal(sql: string) {
  if (
    !sql.trim() ||
    sql.length > 65536 ||
    sql.includes('\\') ||
    sql.includes('\0')
  )
    throw new SetupError(
      'Enter SQL only, up to 64 KiB. Shell and psql commands are unavailable.'
    );
  return command(
    [
      'psql',
      '-X',
      '-w',
      '-h',
      '127.0.0.1',
      '-p',
      String(POSTGRES_PORT),
      '-U',
      POSTGRES_USER,
      '-d',
      POSTGRES_DATABASE,
      '-v',
      'ON_ERROR_STOP=1',
      '-f',
      '-',
    ],
    {
      input: sql,
      env: { PGPASSWORD: POSTGRES_PASSWORD, PGCONNECT_TIMEOUT: '5' },
      failure:
        'Check SQL syntax, psql installation and the local database. Earlier statements may have committed.',
    }
  );
}

export function postgresTool() {
  return {
    agent: {
      inputs: { sql: 'string' },
      required: ['sql'],
      writes: 'Run SQL as the local database administrator.',
    } as const,
    title: 'Local PostgreSQL',
    view: () =>
      '<p>Local database on port ' +
      String(POSTGRES_PORT) +
      '. Queries run as the local database administrator. Changes take effect immediately.</p><label>SQL<textarea name="sql" rows="9" maxlength="65536" required>SELECT current_database();</textarea></label><button>Execute SQL</button>',
    async submit(data: FormData) {
      const output = await queryLocal(field(data, 'sql'));
      return {
        done: true,
        data: output,
        html:
          '<h2>Query complete</h2><pre>' +
          escape(output.slice(0, 200000)) +
          '</pre>' +
          (output.length > 200000 ? '<p>Output truncated.</p>' : ''),
      };
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || !['-c', '--command'].includes(args[0] ?? ''))
    throw new SetupError('Use -c SQL');
  process.stdout.write((await queryLocal(args[1] ?? '')) + '\n');
}
