// @io-wall-ok environment process filesystem

import { context, github } from '@platform/factory-server/github';
import { publish } from '@platform/factory-server/publish';
import { scriptClock } from '../../script-clock';
import { repairConfig } from '../config';

async function requestRefill() {
  const output = process.env['GITHUB_OUTPUT'];
  if (output) await Bun.write(output, 'refill=true\n');
}

const base = process.env['GITHUB_SHA'];
const file = process.argv[2];
const token = process.env['PUBLISH_TOKEN'];
if (!file || !base || !token)
  throw new Error(
    'Expected proposal path, base SHA and publication credential'
  );
const { id, run } = context();
const proposal: unknown = await Bun.file(file).json();
const outcome = await publish(
  github(),
  github(token),
  {
    id,
    run,
    base,
    now: scriptClock.now(),
    onRejected: async (reason) => {
      const message =
        reason === 'review'
          ? 'Maintainer review required.'
          : 'No valid proposal. See the issue for details.';
      process.stdout.write(
        `::warning title=No repair merged for issue #${id}::${message}\n`
      );
      await requestRefill();
    },
    onMerged: requestRefill,
    allow: repairConfig(process.env).allow,
    original: async (path) => {
      const source = Bun.file(path);
      return (await source.exists()) ? source.text() : '';
    },
  },
  proposal
);

const summary = process.env['GITHUB_STEP_SUMMARY'];
if (summary) await Bun.write(summary, `### Issue #${id}\n\n${outcome}\n`);
process.stdout.write(`Issue #${id} — ${outcome}\n`);
