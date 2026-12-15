import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { AppFrame } from '@pkgs/ui-root-client-ts/app-frame';
import { cleanup } from '@solidjs/testing-library';
import { renderUi } from './render';

afterEach(cleanup);

const REPO_ROOT = join(import.meta.dir, '../../..');

function readStylesheet(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

describe('top-bar width invariance', () => {
  test('AppBar, SpaceBar, and AppFrame header all lock to --ui-max-width-wide while side-rail never overrides shell regions', () => {
    const barCss = readStylesheet(
      'pkgs/ui-root-client-ts/src/app-bar/bar-surface.module.css'
    );
    const spaceBarCss = readStylesheet(
      'pkgs/space-ui-client-ts/src/space-shell/space-shell.module.css'
    );
    const appFrameCss = readStylesheet(
      'pkgs/ui-root-client-ts/src/app-frame/app-frame.module.css'
    );
    const sideRailCss = readStylesheet(
      'pkgs/game-ui-client-ts/src/game-session-layout/side-rail.module.css'
    );

    expect(barCss).toMatch(
      /\.appBarFrame\s*\{[^}]*max-width:\s*var\(--ui-max-width-wide\);/
    );
    expect(spaceBarCss).toMatch(
      /\.spaceBarFrame\s*\{[^}]*max-width:\s*var\(--ui-max-width-wide\);/
    );
    expect(appFrameCss).toMatch(
      /\.content:has\(\[data-stage-canvas="board"\]\)/
    );
    expect(sideRailCss).not.toMatch(/\[data-region="(?:column|header)"\]/);
  });

  test('AppFrame locks [data-region="header"] to max-w-ui-wide even when stage content hosts a board canvas', () => {
    const { container } = renderUi(
      () => (
        <AppFrame header={<div data-testid="top-bar">Top</div>}>
          <div data-stage-canvas="board">Board</div>
        </AppFrame>
      ),
      { width: 1440, height: 900 }
    );

    const header = container.querySelector('[data-region="header"]');
    const column = container.querySelector('[data-region="column"]');
    const content = container.querySelector('[data-region="content"]');
    expect(header?.className).toContain('max-w-ui-wide');
    expect(column?.className).not.toContain('max-w-ui-wide');
    expect(content?.querySelector('[data-stage-canvas="board"]')).not.toBeNull();
  });
});
