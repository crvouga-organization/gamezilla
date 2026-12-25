import { describe, expect, test } from 'bun:test';
import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';
import { bunWebviewRuntime } from '@product/test-world-harness/bun-webview';
import { inProcessRuntime } from '@product/test-world-harness/in-process';

describe('product hosts', () => {
  test('both hosts are exported factories', () => {
    expect(typeof inProcessRuntime).toBe('function');
    expect(typeof bunWebviewRuntime).toBe('function');
  });

  test('the bun-webview host compiles for the bun target', async () => {
    const build = await Bun.build({
      entrypoints: [`${import.meta.dir}/../src/bun-webview.ts`],
      target: 'bun',
      external: readWorkspaces(findWorkspaceRoot(import.meta.dir)).flatMap(
        ({ name }) => [name, name + '/*']
      ),
    });
    if (!build.success) {
      console.error('bun-webview build errors:', build.logs);
    }
    expect(build.success).toBe(true);
  });
});
