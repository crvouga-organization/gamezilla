// @io-wall-ok build

import { assert } from '@platform/assert-shared/singleton';
import { bootBrowserBugReports } from '@platform/feedback-client/wall';
import { renderApplication } from '@platform/ui-shell-client/workspace-entry';
import './polyfill-entry';

const root = document.getElementById('root');
assert.ok(root !== null, 'root element is missing');

bootBrowserBugReports({
  build: import.meta.env.VITE_COMMIT_HASH ?? 'unknown',
  endpoint: new URL('/api/bug-reports', location.origin).href,
  startApplication: async () => {
    root.replaceChildren();
    const { HarnessBoot } = await import('./harness-boot');
    const dispose = renderApplication(() => <HarnessBoot />, root);
    if (import.meta.hot) import.meta.hot.dispose(dispose);
  },
});
