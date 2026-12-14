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
  '<p>Choose a start and a later end time in UTC. Leave the cursor blank for the first 100 results. To continue, paste the cursor from the previous page.</p><label>From UTC<input name="from" type="datetime-local" required></label><label>Until UTC<input name="until" type="datetime-local" required></label><label>Optional previous page cursor<input name="cursor" pattern="[a-zA-Z0-9_\\x2d]{1,100}" title="Use up to 100 letters, digits, underscores or hyphens"></label>',
  billing,
  {
    agent: {
      inputs: { from: 'string', until: 'string', cursor: 'string' },
      required: ['from', 'until'],
      notes: 'UTC YYYY-MM-DDTHH:mm without suffix. Up to 100 results.',
    },
  }
);
