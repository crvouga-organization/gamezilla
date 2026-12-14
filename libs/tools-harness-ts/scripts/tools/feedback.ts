import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function feedback(data: FormData) {
  const id = field(data, 'id');
  if (id && !/^[a-zA-Z0-9-]{1,100}$/.test(id))
    throw new SetupError('Check the report ID.');
  return [
    'bun',
    'pkgs/feedback-server-ts/scripts/reports.ts',
    ...(id ? ['--inspect', id] : ['--list']),
  ];
}
export default report(
  'Bug reports',
  '<label>Report ID<input name="id" pattern="[a-zA-Z0-9\\x2d]{1,100}" title="Use up to 100 letters, digits or hyphens" placeholder="Leave blank to list reports"></label>',
  feedback,
  { agent: { inputs: { id: 'string' }, notes: 'Omit id to list reports.' } }
);
