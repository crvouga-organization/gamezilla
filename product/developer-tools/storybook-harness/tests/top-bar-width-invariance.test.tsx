import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppBar } from '@platform/ui-client/app-bar';
import { AppFrame } from '@platform/ui-client/app-frame';
import { HouseIcon } from '@platform/ui-client/icons';
import { OpeningDirectory } from '@platform/ui-client/opening-directory';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { renderUi } from './render';

afterEach(cleanup);

const REPO_ROOT = join(import.meta.dir, '../../../..');

function readStylesheet(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

function renderBarFrame(
  renderNode: () => JSX.Element,
  size: { width: number; height: number }
): { frame: Element; classes: string[] } {
  const { container } = renderUi(renderNode, size);
  const frame = container.querySelector('[data-bar-frame]');
  if (frame === null) throw new Error('Expected [data-bar-frame]');
  return { frame, classes: frame.className.split(/\s+/).filter(Boolean) };
}

function openingDirectoryFixture(): JSX.Element {
  return (
    <OpeningDirectory
      product="Acme"
      navLabel="Navigation"
      breadcrumbLabel="Breadcrumb"
      title="Spaces"
      actionLabel="New space"
      onAction={() => undefined}
      topicsLabel="Topics"
      topics={[{ value: 'active', label: 'Active' }]}
      currentTopic="active"
      onSelectTopic={() => undefined}
      emptyIcon={HouseIcon}
      emptyTitle="Empty"
      emptyBody="Body"
      navItems={[
        {
          id: 'spaces',
          label: 'Spaces',
          icon: HouseIcon,
          active: true,
          onClick: () => undefined,
        },
      ]}
      tabItems={[
        {
          id: 'spaces',
          label: 'Spaces',
          icon: HouseIcon,
          current: true,
          onPress: () => undefined,
        },
      ]}
    />
  );
}

function appBarFixture(): JSX.Element {
  return (
    <AppBar
      leading={<span>Brand</span>}
      items={[
        {
          id: 'spaces',
          label: 'Spaces',
          icon: HouseIcon,
          active: true,
          onClick: () => undefined,
        },
      ]}
    />
  );
}

describe('shell max-width invariance', () => {
  test('AppBar and SpaceBar share one Bar frame locked to --ui-max-width-wide while skin.css and side-rail never override shell regions', () => {
    const barCss = readStylesheet(
      'platform/ui/ui-client/src/app-bar/bar-surface.module.css'
    );
    const spaceBarCss = readStylesheet(
      'product/spaces/space-ui-client/src/space-shell/space-shell.module.css'
    );
    const skinCss = readStylesheet('platform/ui/ui-client/skin.css');
    const sideRailCss = readStylesheet(
      'product/play/game-ui-client/src/game-session-layout/side-rail.module.css'
    );

    expect(barCss).toMatch(
      /\.barFrame\s*\{[^}]*max-width:\s*var\(--ui-max-width-wide\);/
    );
    expect(barCss).toMatch(
      /\.barFrame\[data-layout="wide"\]\s*\{[^}]*border-radius:\s*var\(--ui-radius-bar\);[^}]*background-color:\s*var\(--ui-color-surface\);/
    );
    expect(barCss).toMatch(
      /\.barFrame\[data-layout="compact"\]\s*\{[^}]*background-color:\s*var\(--ui-color-surface\);[^}]*border-bottom:\s*var\(--ui-space-hairline\)\s+solid\s+var\(--ui-color-border\);/
    );
    expect(spaceBarCss).not.toMatch(
      /\.shell\[data-layout="wide"\]\s*>\s*\.spaceBarFrame/
    );
    expect(spaceBarCss).not.toMatch(
      /\.spaceBarFrame\s*\{[^}]*border-bottom\s*:/
    );
    expect(spaceBarCss).not.toMatch(/\.spaceBarFrame\s*\{[^}]*max-width\s*:/);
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

describe('unified top-bar frame', () => {
  test('AppBar, OpeningDirectory, and SpaceBar mount the same shared Bar frame on wide and compact layouts', () => {
    const app = renderBarFrame(appBarFixture, { width: 1440, height: 900 });
    expect(app.frame.getAttribute('data-layout')).toBe('wide');
    expect(app.frame.querySelector('[data-component="AppBar"]')).not.toBeNull();
    const sharedFrameClass = app.classes[0];
    if (sharedFrameClass === undefined) {
      throw new Error('Expected shared top-bar frame class');
    }
    cleanup();

    const opening = renderBarFrame(openingDirectoryFixture, {
      width: 1440,
      height: 900,
    });
    expect(opening.frame.getAttribute('data-layout')).toBe('wide');
    expect(opening.classes).toContain(sharedFrameClass);
    cleanup();

    const wideSpace = renderBarFrame(
      () => (
        <SpaceShell spaceName="Table" onBack={() => undefined}>
          <div>Stage</div>
        </SpaceShell>
      ),
      { width: 1440, height: 900 }
    );
    expect(wideSpace.frame.getAttribute('data-layout')).toBe('wide');
    expect(
      wideSpace.frame.querySelector('[data-component="SpaceBar"]')
    ).not.toBeNull();
    expect(wideSpace.classes).toContain(sharedFrameClass);
    cleanup();

    const compactSpace = renderBarFrame(
      () => (
        <SpaceShell spaceName="Table" onBack={() => undefined}>
          <div>Stage</div>
        </SpaceShell>
      ),
      { width: 390, height: 844 }
    );
    expect(compactSpace.frame.getAttribute('data-layout')).toBe('compact');
    expect(compactSpace.classes).toContain(sharedFrameClass);
  });

  test('ghost top-bar controls suppress duplicate clickableTint overlays and keep danger-ghost WCAG AA contrast over --ui-color-surface', () => {
    const keysCss = readStylesheet('platform/ui/ui-client/skin-keys.css');
    expect(keysCss).toMatch(
      /\.btn\[data-face\$="-ghost"\]::after\s*\{[^}]*display:\s*none;/
    );
    expect(keysCss).toMatch(
      /\.btn\[data-face="danger-ghost"\]:is\(\s*:enabled:active,\s*:enabled\[data-touch-pressed="true"\],\s*\[data-pressed="true"\]\s*\)\s*\{[^}]*background-color:\s*var\(--ui-color-destructive-surface\);/
    );
  });
});
