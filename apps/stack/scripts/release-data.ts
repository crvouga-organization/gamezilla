// @io-wall-ok filesystem environment process
import { appendFileSync } from 'node:fs';
import { publishPermissionPolicy } from '@apps/api/scripts/publish-policy';
import { claimReleaseData } from '@product/app-shell-server/migrate';
import { runMigration } from '@product/app-shell-server/run-migration';
import {
  dataOutputLines,
  type ReleaseDataPorts,
  writeReleaseData,
} from '@product/infra-server/release-outputs';

const PRODUCTION: ReleaseDataPorts = {
  claim: claimReleaseData,
  migrate: () => runMigration({ phase: 'schema' }),
  publishPolicy: publishPermissionPolicy,
};

export async function publishReleaseData(sequence: number): Promise<void> {
  const outcome = await writeReleaseData(PRODUCTION, sequence);
  const lines = `${dataOutputLines(outcome, sequence).join('\n')}\n`;
  process.stdout.write(lines);
  const output = process.env['GITHUB_OUTPUT'];
  if (output) appendFileSync(output, lines);
}
