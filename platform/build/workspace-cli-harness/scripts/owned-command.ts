#!/usr/bin/env bun
// @io-wall-ok process
import { join } from 'node:path';
import { enterDevOwner } from '@platform/dev-owner-server/dev-owner-entry';
import { superviseDev } from '@platform/dev-owner-server/dev-owner-supervisor';

const root = join(import.meta.dirname, '../../../..');
const args = process.argv.slice(2);
if (args[0] === '--') args.shift();
const command = args.shift();
if (!command) throw new Error('Usage: bun run own -- <command> [arguments]');
await enterDevOwner(root, import.meta.filename, [command, ...args]);
process.exit(await superviseDev(root, command, args));
