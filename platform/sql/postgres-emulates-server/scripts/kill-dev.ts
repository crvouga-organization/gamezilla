import { join } from 'node:path';
import { gcDevOwner } from '@platform/dev-owner-server/dev-owner-gc';

await gcDevOwner(join(import.meta.dirname, '../../../..'), true);
