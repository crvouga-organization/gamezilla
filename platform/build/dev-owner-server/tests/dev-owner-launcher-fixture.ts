import { fileURLToPath } from 'node:url';
import { enterDevOwner } from '@platform/dev-owner-server/dev-owner-entry';
import { superviseDev } from '@platform/dev-owner-server/dev-owner-supervisor';

const root = process.argv[2] ?? '';
await enterDevOwner(root, import.meta.filename, [root]);
process.exit(
  await superviseDev(root, 'node', [
    fileURLToPath(new URL('./dev-owner-node-fixture.cjs', import.meta.url)),
    'parent',
  ])
);
