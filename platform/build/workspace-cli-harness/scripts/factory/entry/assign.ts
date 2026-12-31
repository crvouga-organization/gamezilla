// @io-wall-ok environment process clock
import { assign, assignCI } from '@platform/factory-server/assign';
import { github, runId } from '@platform/factory-server/github';

import { ciRepairIssue } from '../config';

const issue = ciRepairIssue(process.env);
const selected = issue
  ? await assignCI(github(), runId(), Date.now(), issue)
  : await assign(
      github(),
      runId(),
      Date.now(),
      Number(process.env['AGENT_CONCURRENCY'] || 2)
    );
process.stdout.write(`issues=${JSON.stringify(selected)}\n`);
