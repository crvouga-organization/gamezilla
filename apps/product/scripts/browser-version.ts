// @io-wall-ok process
import {
  chromeVersion,
  findChrome,
} from '@platform/ui-testing-bun-webview-server/test-browser';

if (import.meta.main) {
  const path = findChrome();
  process.stdout.write(
    `${JSON.stringify({ chrome: path === null ? null : chromeVersion(path) })}\n`
  );
}
