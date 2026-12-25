import { command } from '@platform/os-server/setup-command';
import { field, SetupError } from '@platform/os-server/tool-form';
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
    view: () => ({ task: 'trace', operations }) as const,
    async submit(data: FormData) {
      const result = await command(
        [
          'bun',
          'product/infrastructure/infra-secrets-server/scripts/obs.ts',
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
