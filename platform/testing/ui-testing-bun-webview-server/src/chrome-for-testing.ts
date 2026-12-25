// @io-wall-ok platform
import { join } from 'node:path';
import { chromeArchivePath } from '@pkgs/ui-testing-bun-webview-shared-ts/chrome-for-testing';

export { CHROME_FOR_TESTING_TOOL } from '@pkgs/ui-testing-bun-webview-shared-ts/chrome-for-testing';

export function chromeForTestingBinary(
  installDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  return join(installDir, chromeArchivePath(platform));
}
