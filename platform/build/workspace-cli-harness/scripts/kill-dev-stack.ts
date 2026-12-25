#!/usr/bin/env bun
// @io-wall-ok process
import { join } from 'node:path';
import { gcDevOwner } from '@platform/dev-owner-server/dev-owner-gc';

await gcDevOwner(
  join(import.meta.dirname, '../../../..'),
  !process.argv.includes('--gc'),
  {
    stopFirst: (command) =>
      command.endsWith('scripts/dev-service.ts population'),
  }
);
