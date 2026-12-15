import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppFrame } from '@pkgs/ui-root-client-ts/app-frame';
import { cleanup } from '@solidjs/testing-library';
import { renderUi } from './render';

afterEach(cleanup);

const REPO_ROOT = join(import.meta.dir, '../../..');

function readStylesheet(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

describe('shell max-width invariance', () => {
  test('AppBar and SpaceBar lock to --ui-max-width-wide while skin.css and side-rail never override shell regions', () => {
    const barCss = readStylesheet(
      'pkgs/ui-root-client-ts/src/app-bar/bar-surface.module.css'
    );
    const spaceBarCss = readStylesheet(
      'pkgs/space-ui-client-ts/src/space-shell/space-shell.module.css'
    );
    const skinCss = readStylesheet('pkgs/ui-root-client-ts/skin.css');
    const sideRailCss = readStylesheet(
      'pkgs/game-ui-client-ts/src/game-session-layout/side-rail.module.css'
    );

    expect(barCss).toMatch(
      /\.appBarFrame\s*\{[^}]*max-width:\s*var\(--ui-max-width-wide\);/
    );
    expect(spaceBarCss).toMatch(
      /\.spaceBarFrame\s*\{[^}]*max-width:\s*var\(--ui-max-width-wide\);/
    );
    expect(skinCss).not.toMatch(/\[data-region="(?:column|header|content)"\]/);
    expect(skinCss).not.toMatch(/data-stage-canvas/);
    expect(sideRailCss).not.toMatch(
      /\[data-region="(?:column|header|content)"\]/
    );
  });

  test('AppFrame locks [data-region="column"] to max-w-ui-wide so header and content share the invariant bound even on board screens', () => {
    const { container } = renderUi(
      () => (
        <AppFrame header={<div data-testid="top-bar">Top</div>}>
          <div data-game-fixed="true">Board</div>
        </AppFrame>
      ),
      { width: 1440, height: 900 }
    );

    const header = container.querySelector('[data-region="header"]');
    const column = container.querySelector('[data-region="column"]');
    const content = container.querySelector('[data-region="content"]');
    expect(column?.className).toContain('max-w-ui-wide');
    expect(column?.className).toContain('mx-auto');
    expect(column).not.toBeNull();
    expect(header?.parentElement === column).toBe(true);
    expect(content?.parentElement === column).toBe(true);
    expect(content?.querySelector('[data-game-fixed="true"]')).not.toBeNull();
  });
});
