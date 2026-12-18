import { expect, test } from 'bun:test';
import { APP_ICON_SVG } from '@pkgs/ui-root-shared-ts/app-icon';
import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';
import { startupShellIssues } from '@pkgs/ui-root-shared-ts/testing';

function colorFindings(html: string): string[] {
  return startupShellIssues(html, 'harness').filter((issue) =>
    issue.endsWith(' is not a design-token color')
  );
}

test('startup shell colors match hex, functions, and one-level color-mix', () => {
  const mixed = 'color-mix(in srgb, rgb(9, 8, 7) 40%, white)';
  const html = [
    '#ff00ee',
    'rgb(1, 2, 3)',
    'rgba(1, 2, 3, 0.5)',
    'hsl(10, 20%, 30%)',
    'hsla(10, 20%, 30%, 0.4)',
    'oklch(0.7 0.1 180)',
    mixed,
    '#ab',
    '#ff00eeg',
    '#abc-def',
    '#ff00ee',
  ].join(' ');
  expect(colorFindings(html)).toEqual([
    '#ff00ee is not a design-token color',
    'rgb(1, 2, 3) is not a design-token color',
    'rgba(1, 2, 3, 0.5) is not a design-token color',
    'hsl(10, 20%, 30%) is not a design-token color',
    'hsla(10, 20%, 30%, 0.4) is not a design-token color',
    'oklch(0.7 0.1 180) is not a design-token color',
    `${mixed} is not a design-token color`,
    '#abc is not a design-token color',
    '#ff00ee is not a design-token color',
  ]);
});

test('design-token and icon colors stay off the startup shell findings', () => {
  const token = COLOR_PALETTES.dark.background;
  expect(colorFindings(`${token} ${APP_ICON_SVG}`)).toEqual([]);
});

test('repeated hsl prefixes after rgb( do not hide a later hex color', () => {
  const html = `rgb(${'hsl('.repeat(8000)} #ff00ee`;
  expect(colorFindings(html)).toEqual(['#ff00ee is not a design-token color']);
});

test('rgb( consumes hsl( copies through the first closing parenthesis', () => {
  const body = `${'hsl('.repeat(5)})`;
  expect(colorFindings(`rgb(${body}`)).toEqual([
    `rgb(${body} is not a design-token color`,
  ]);
});

test('a doubly nested color-mix does not swallow the following color', () => {
  expect(colorFindings('color-mix(foo(bar(baz))) #ff00ee')).toEqual([
    '#ff00ee is not a design-token color',
  ]);
});
