#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { releaseOutputLines } from '@product/infra-server/release-outputs';
import { uploadedRelease } from '@product/infra-server/worker-deploy';

const lines = releaseOutputLines(
  uploadedRelease(join(import.meta.dirname, '..'))
);
process.stdout.write(`${lines.join('\n')}\n`);
const output = process.env['GITHUB_OUTPUT'];
if (output) appendFileSync(output, `${lines.join('\n')}\n`);
