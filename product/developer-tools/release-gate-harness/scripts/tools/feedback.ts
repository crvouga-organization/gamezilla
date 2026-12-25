import { field, SetupError } from '@platform/os-server/tool-form';
import { report } from '../tool-reports';

function feedback(data: FormData) {
  const id = field(data, 'id');
  if (id && !/^[a-zA-Z0-9-]{1,100}$/.test(id))
    throw new SetupError('Check the report ID.');
  return [
    'bun',
    'product/feedback/feedback-server/scripts/reports.ts',
    ...(id ? ['--inspect', id] : ['--list']),
  ];
}
export default report(
  'Bug reports',
  { task: 'report', subject: 'feedback' },
  feedback,
  { agent: { inputs: { id: 'string' }, notes: 'Omit id to list reports.' } }
);
