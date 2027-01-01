// @io-wall-ok environment process filesystem
import { workProgram } from '@platform/factory-server/work-program';
import { repairConfig } from '../config';

const file = process.argv[2];
if (!file) throw new Error('Missing proposal path');
const result = await workProgram(repairConfig(process.env));
if ('reason' in result)
  process.stdout.write(
    '::warning::No repair proposed. The publisher will record the reason on the issue.\n'
  );
await Bun.write(file, JSON.stringify(result));
