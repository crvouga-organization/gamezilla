// @io-wall-ok environment process filesystem
import { workProgram } from '@platform/factory-server/work-program';
import { repairConfig } from '../config';

const file = process.argv[2];
if (!file) throw new Error('Missing proposal path');
await Bun.write(
  file,
  JSON.stringify(await workProgram(repairConfig(process.env)))
);
