#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync } from 'node:fs';
import { dataOutputLines } from '@product/infra-server/release-outputs';

const lines = dataOutputLines('applied');
process.stdout.write(`${lines.join('\n')}\n`);
const output = process.env['GITHUB_OUTPUT'];
if (output) appendFileSync(output, `${lines.join('\n')}\n`);
