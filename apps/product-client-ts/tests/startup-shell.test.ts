import { expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  androidLaunchColorIssues,
  startupShellIssues,
} from '@pkgs/ui-root-shared-ts/testing';
import { openingDocument } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';

const opening = openingDocument(
  join(import.meta.dir, '../../..'),
  'application'
);

// regression: startup-shell-palette-drift
test('the opening document paints navigation in the product palette', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'product')).toEqual([]);
});

// regression: boot-opening-layout-flash
// regression: startup-reset-and-action-shift
// regression: opening-spaces-action
// regression: opening-name-shifts-when-font-arrives
test('the opening document is one fixed overlay the app replaces in one frame, and keeps the app hidden until it reveals', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  const doc = new DOMParser().parseFromString(
    opening.render(html),
    'text/html'
  );
  const shell = doc.querySelector('[data-startup-shell]');
  expect(shell).not.toBeNull();
  expect([...(shell?.children ?? [])].map((child) => child.className)).toEqual([
    'startup-shell-logo',
    'activity-socket',
  ]);
  expect(shell?.getAttribute('aria-label')).toBe('Opening %BRAND_NAME%');
  expect(shell?.querySelector('h1')).toBeNull();
  expect(shell?.querySelector('.startup-shell-logo')?.textContent).toBe(
    '%BRAND_MARK%'
  );
  expect(doc.querySelectorAll('body script:not([type="module"])')).toHaveLength(
    0
  );
  expect(shell?.nextElementSibling?.id).toBe('root');
  expect(doc.head.textContent).toContain(
    '[data-startup-shell] ~ #root {\n  visibility: hidden;'
  );
  expect(doc.head.textContent).toContain('.startup-shell {');
  expect(doc.head.textContent).toMatch(
    /\.startup-shell \{[^}]*position: fixed;/
  );
  expect(doc.head.textContent).toMatch(
    /\.startup-shell \{[^}]*font-family: var\(--ui-font-system, system-ui, sans-serif\);/
  );
});

// regression: splash-spinner-shown-on-every-opening
test('the opening splash shows its activity indicator only once the startup is slow', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  const textOrEmpty = (value: string | null): string => value ?? '';
  const head = textOrEmpty(
    new DOMParser().parseFromString(opening.render(html), 'text/html').head
      .textContent
  );
  expect(head).toMatch(
    /\.startup-shell \.activity-socket \{[^}]*visibility: hidden;/
  );
  expect(head).toMatch(
    /\.startup-shell-slow \.activity-socket \{[^}]*visibility: visible;/
  );
  expect(head.indexOf('.startup-shell .activity-socket {')).toBeLessThan(
    head.indexOf('.startup-shell-slow .activity-socket {')
  );
});

test('the opening reserves the indicator footprint before its SVG arrives', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  const doc = new DOMParser().parseFromString(
    opening.render(html),
    'text/html'
  );
  const textOrEmpty = (value: string | null): string => value ?? '';
  const socket = /\.startup-shell \.activity-socket\s*\{([^}]+)\}/.exec(
    textOrEmpty(doc.head.textContent)
  )?.[1];
  const indicator = doc.querySelector('.activity-socket svg');
  for (const dimension of ['width', 'height']) {
    const size = indicator?.getAttribute(dimension);
    expect(size).toBeTruthy();
    if (size === null || size === undefined)
      throw new Error(`missing ${dimension} attribute`);
    expect(socket).toContain(dimension + ': ' + size + 'px');
  }
});

test('apple launch images follow light and dark for every screen', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  const rendered = opening.render(html);
  const count = (scheme: 'dark' | 'light') =>
    rendered.match(new RegExp('apple-splash-' + scheme + '-', 'g'))?.length ??
    0;
  expect(count('dark')).toBeGreaterThan(0);
  expect(count('light')).toBe(count('dark'));
  expect(rendered).toContain('(prefers-color-scheme: light)');
  expect(rendered).toContain('(prefers-color-scheme: dark)');
});

test('android splash colors are the light and dark theme canvases', async () => {
  const res = join(import.meta.dir, '../android/app/src/main/res');
  const light = await Bun.file(join(res, 'values/colors.xml')).text();
  const dark = await Bun.file(join(res, 'values-night/colors.xml')).text();
  expect(androidLaunchColorIssues(light, dark)).toEqual([]);
});

test('iOS displays only the launch canvas until SwiftUI draws the current icon', async () => {
  const app = join(import.meta.dir, '../ios/App/App');
  const plist = await Bun.file(join(app, 'Info.plist')).text();
  expect(plist).toMatch(
    /<key>UILaunchScreen<\/key>\s*<dict>\s*<key>UIColorName<\/key>\s*<string>LaunchCanvas<\/string>\s*<\/dict>/
  );
  expect(plist).not.toContain('UILaunchStoryboardName');
  expect(
    await Bun.file(app + '.xcodeproj/project.pbxproj').text()
  ).not.toContain('LaunchScreen.storyboard');
  expect(await Bun.file(join(app, 'App.swift')).text()).toContain(
    'Image("Splash")'
  );
});
