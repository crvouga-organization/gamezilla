// @io-wall-ok environment process clock filesystem
import { assign, assignCI } from '@platform/factory-server/assign';
import { github, runId } from '@platform/factory-server/github';

import { ciRepairIssue } from '../config';

const issue = ciRepairIssue(process.env);
const { selected, summary } = issue
  ? {
      selected: await assignCI(github(), runId(), Date.now(), issue),
      summary: `Assigned targeted CI issue #${issue}.`,
    }
  : await assign(
      github(),
      runId(),
      Date.now(),
      Number(process.env['AGENT_CONCURRENCY'] || 2)
    );
process.stdout.write(`issues=${JSON.stringify(selected)}\n`);

const file = process.env['GITHUB_STEP_SUMMARY'];
if (file) await Bun.write(file, `### Repair queue\n\n${summary}\n`);
