import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function billing(form: FormData) {
  const from = field(form, 'from') + 'Z';
  const until = field(form, 'until') + 'Z';
  const cursor = field(form, 'cursor');
  if (
    !(Date.parse(from) < Date.parse(until)) ||
    (cursor && !/^[\w-]{1,100}$/.test(cursor))
  )
    throw new SetupError('Check the UTC dates and optional page cursor.');
  return [
    'bun',
    'libs/billing-server-ts/scripts/cancellation-feedback-report.ts',
    from,
    until,
    ...(cursor ? [cursor] : []),
  ];
}
export default report(
  'Cancellation feedback',
  { task: 'report', subject: 'billing' },
  billing,
  {
    agent: {
      inputs: { from: 'string', until: 'string', cursor: 'string' },
      required: ['from', 'until'],
      notes: 'UTC YYYY-MM-DDTHH:mm without suffix. Up to 100 results.',
    },
  }
);
