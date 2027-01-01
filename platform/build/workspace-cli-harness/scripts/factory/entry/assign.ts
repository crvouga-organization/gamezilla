// @io-wall-ok environment process filesystem
import { assign, assignCI } from '@platform/factory-server/assign';
import { github, runId } from '@platform/factory-server/github';
import { scriptClock } from '../../script-clock';
import { ciRepairIssue } from '../config';

const issue = ciRepairIssue(process.env);
const { selected, summary } = issue
  ? {
      selected: await assignCI(github(), runId(), scriptClock.now(), issue),
      summary: `Assigned targeted CI issue #${issue}.`,
    }
  : await assign(
      github(),
      runId(),
      scriptClock.now(),
      Number(process.env['AGENT_CONCURRENCY'] || 2)
    );
process.stdout.write(`issues=${JSON.stringify(selected)}\n`);

const file = process.env['GITHUB_STEP_SUMMARY'];
if (file) await Bun.write(file, `### Repair queue\n\n${summary}\n`);
