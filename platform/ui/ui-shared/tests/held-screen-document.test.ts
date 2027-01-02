import { expect, test } from 'bun:test';
import { compileOpening } from '@platform/ui-shared/document-build';
import { heldScreenScript } from '@platform/ui-shared/held-screen-page';

test('only the web app can keep the old screen up during a restart', () => {
  const script = `<script>${heldScreenScript()}</script>`;
  expect(script.match(/<\/script>/gi)).toEqual(['</script>']);
  expect(compileOpening('site').inlineStyles('')).toContain(script);
  for (const subject of ['application', 'installed', 'harness'] as const)
    expect(compileOpening(subject).inlineStyles('')).not.toContain(script);
});
