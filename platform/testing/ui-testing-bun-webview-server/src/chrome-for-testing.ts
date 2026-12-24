// @io-wall-ok platform
import { join } from 'node:path';
import { chromeArchivePath } from '@platform/ui-testing-bun-webview-shared/chrome-for-testing';

export { CHROME_FOR_TESTING_TOOL } from '@platform/ui-testing-bun-webview-shared/chrome-for-testing';

export function chromeForTestingBinary(
  installDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  return join(installDir, chromeArchivePath(platform));
}
