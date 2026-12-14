import { command } from '@pkgs/os-server-ts/setup-command';
import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { reportPage } from './tool-output';

const operations = [
  'last',
  'errors',
  'slow',
  'find',
  'trace',
  'span',
  'diff',
  'mutation',
  'test',
  'person',
  'user',
  'tail',
  'platform',
  'schema',
];
function value(data: FormData, key: string) {
  const input = field(data, key);
  if (
    !input ||
    input.startsWith('-') ||
    input.length > 160 ||
    /[\r\n\0]/.test(input)
  )
    throw new SetupError(
      'Check the ' + key + ' field for the selected operation.'
    );
  return input;
}
export function traceArgs(data: FormData) {
  const op = field(data, 'operation');
  if (!operations.includes(op))
    throw new SetupError('Choose an available query.');
  const args = [op];
  if (
    ['find', 'user', 'test', 'mutation', 'trace', 'span', 'diff'].includes(op)
  )
    args.push(value(data, 'identifier'));
  if (op === 'span' || op === 'diff') args.push(value(data, 'second'));
  if (op === 'person')
    args.push('--name', value(data, 'identifier'), '--at', value(data, 'time'));
  if (op === 'platform') args.push('--service', value(data, 'identifier'));
  if (op === 'user' && field(data, 'time'))
    args.push('--at', value(data, 'time'));
  addFilters(args, data, op);
  return args;
}
function addFilters(args: string[], data: FormData, op: string) {
  const duration = field(data, 'duration');
  if (duration) {
    if (!/^[1-9]\d{0,3}[smhd]$/.test(duration))
      throw new SetupError('Use a duration such as 30m or 1h.');
    args.push(
      ['errors', 'slow'].includes(op) ? '--since' : '--window',
      duration
    );
  }
  if (data.has('prod')) args.push('--source', 'prod');
  if (op === 'last' && data.has('errors')) args.push('--errors');
}
export function observationTool() {
  return {
    agent: {
      inputs: {
        operation: operations,
        identifier: 'string',
        second: 'string',
        time: 'string',
        duration: 'string',
        prod: 'boolean',
        errors: 'boolean',
      },
      required: ['operation'],
      notes:
        'Use identifier for searches, traces, people and services. span and diff require second. person requires time. Example duration 30m. platform uses Cloudflare.',
    } as const,
    title: 'Explore traces',
    view: () =>
      '<p>For recent activity, keep <strong>last</strong> and click Search. For a specific event, choose a query and fill in the matching fields.</p><label>Query<select name="operation">' +
      operations.map((op) => '<option>' + op + '</option>').join('') +
      '</select></label><label>Identifier, search term, person, test or service<input name="identifier" maxlength="160"></label><label>Span ID or comparison trace ID<small>Only for span or diff. Enter the first trace ID above.</small><input name="second"></label><label>Time for person or user<small>Required for person. Example <code>7pm MST</code></small><input name="time" placeholder="7pm MST"></label><label>Optional time window<small>Examples <code>30m</code> or <code>1h</code></small><input name="duration" pattern="[1-9][0-9]{0,3}[smhd]" title="Use 1 to 9999 followed by s, m, h or d" placeholder="30m"></label><label><input type="checkbox" name="errors">Only errors for latest activity</label><label><input type="checkbox" name="prod">Use production traces</label><p>Platform queries always use the configured Cloudflare account.</p><button>Search</button>',
    async submit(data: FormData) {
      const result = await command(
        [
          'bun',
          'libs/secrets-server-ts/scripts/obs.ts',
          ...traceArgs(data),
          '--json',
        ],
        {
          failure:
            'No matching activity or store unavailable. Check the query, trace source and permissions.',
        }
      );
      return reportPage(result);
    },
  };
}
