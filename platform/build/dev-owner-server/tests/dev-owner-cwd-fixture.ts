import { enterDevOwner } from '@platform/dev-owner-server/dev-owner-entry';
import { superviseDev } from '@platform/dev-owner-server/dev-owner-supervisor';

const root = process.argv[2] ?? '';
await enterDevOwner(root, import.meta.filename, [root]);
process.exit(
  await superviseDev(root, 'node', [
    '-e',
    'process.stdout.write(require("./storybook/main.cjs"))',
  ])
);
