import { expect, test } from 'bun:test';
import { stylesheetViolations } from './stylesheet-budget';

const APPLICATION = {
  path: 'assets/opening-a.css',
  source:
    '@layer properties{}@layer ui-sdk;@layer theme{}@property --tw-blur{syntax:"*"}',
};
const MODULE = {
  path: 'assets/board-b.css',
  source: '@layer components{.board{display:grid}}',
};

test('one application stylesheet and its module styles pass', () => {
  expect(stylesheetViolations([APPLICATION, MODULE])).toEqual([]);
});

test('a second copy of the application stylesheet fails the bundle', () => {
  const copy = { ...APPLICATION, path: 'assets/report-c.css' };

  expect(stylesheetViolations([APPLICATION, MODULE, copy])).toEqual([
    expect.stringContaining(
      'assets/report-c.css registers custom properties that assets/opening-a.css already registers'
    ),
  ]);
});

test('component styles must rank below the application layers', () => {
  const late = { ...APPLICATION, source: '@layer theme, ui-sdk;' };

  expect(stylesheetViolations([late])).toEqual([
    expect.stringContaining("must declare '@layer ui-sdk'"),
  ]);
});
