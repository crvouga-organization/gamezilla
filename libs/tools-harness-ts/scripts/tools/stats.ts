import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function stats(form: FormData) {
  const days = Number(field(form, 'days') || '7');
  if (!Number.isInteger(days) || days < 1 || days > 30)
    throw new SetupError('Choose between one and 30 days.');
  return [
    'bun',
    'libs/tools-harness-ts/scripts/ci-stats.ts',
    '--days',
    String(days),
    ...(form.has('online') ? [] : ['--no-github']),
  ];
}
export default report(
  'CI statistics',
  '<label>Days<input type="number" min="1" max="30" name="days" value="7" required></label><label><input type="checkbox" name="online">Include GitHub history using API quota</label>',
  stats,
  {
    agent: {
      inputs: { days: 'integer', online: 'boolean' },
      notes: '1 to 30 days, default 7. Online uses GitHub quota.',
    },
    file: '.cache/ci-stats/CI_STATS.md',
  }
);
