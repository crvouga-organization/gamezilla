// @io-wall-ok process
import { appScreenPaths } from '@product/app-shell-harness/app-screen-paths';

process.stdout.write(`${JSON.stringify(appScreenPaths())}\n`);
process.exit(0);
