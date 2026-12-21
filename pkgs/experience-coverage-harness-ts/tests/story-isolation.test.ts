import { expect, test } from 'bun:test';
import {
  captureStoryFrame,
  launchPinnedBrowser,
  openWorkerPage,
} from '../src/browser-pool';
import { buildAuditTreeInitScript } from '../src/page-audit';

const fixture = `<!doctype html>
<div id="storybook-root"></div>
<script>
  const root = document.getElementById('storybook-root');
  const dismissed = new Set();
  function mount(storyId) {
    root.textContent = dismissed.has(storyId) ? 'Dismissed' : 'Reload';
    dismissed.add(storyId);
    Object.assign(root.dataset, {
      storyCompletedId: storyId, storyStatus: 'success', storyReady: 'true'
    });
  }
  window.__STORYBOOK_PREVIEW__ = {
    storyStoreValue: { userGlobals: { update() {} } },
    channel: { emit(event, {storyId}) { mount(storyId); } }
  };
  mount(new URL(location.href).searchParams.get('id'));
</script>`;

test('a recycled Storybook document cannot retain edited args for a later viewport', async () => {
  const browser = await launchPinnedBrowser(process.env['BUN_CHROME_PATH']);
  try {
    const handle = await openWorkerPage(
      browser,
      await buildAuditTreeInitScript()
    );
    let navigations = 0;
    await handle.page.route('http://127.0.0.1/iframe.html*', (route) => {
      navigations++;
      return route.fulfill({ contentType: 'text/html', body: fixture });
    });
    for (const [index, storyId] of [
      'banner',
      'other',
      'banner',
      'banner',
    ].entries()) {
      await captureStoryFrame({
        handle,
        storyId,
        url: 'http://127.0.0.1/iframe.html?id=' + storyId,
        globals: {},
        width: 320 + index,
        height: 568,
        now: () => 0,
      });
      expect(await handle.page.locator('#storybook-root').textContent()).toBe(
        'Reload'
      );
    }
    expect(navigations).toBe(3);
  } finally {
    await browser.close();
  }
});
