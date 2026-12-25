import { expect, test } from 'bun:test';
import {
  requiredContext,
  requiredOwned,
} from '@platform/a11y-shared/aria-rules';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { byId, page } from './dom';

function failures(document: Document): string[] {
  return auditTree(document.body, [requiredOwned, requiredContext]).map(
    formatFailure
  );
}

test('window tabs belong to their tablist while close buttons stay independent', () => {
  const document = page(
    '<section role="group"><div role="tablist" id="tabs" aria-owns="preview  tests"></div>' +
      '<div><button id="preview" role="tab">Preview</button><button id="close">Close</button></div>' +
      '<div><button id="tests" role="tab">Tests</button></div></section>'
  );
  expect(failures(document)).toEqual([]);
  const tabs = byId(document, 'tabs');
  tabs.setAttribute('aria-owns', 'preview');
  expect(failures(document)).toEqual([
    'ff89c9 ARIA required context role (WCAG 1.3.1): tab "Tests"',
  ]);
  tabs.setAttribute('aria-owns', 'preview tests close');
  expect(failures(document)).toEqual([
    'bc4a75 ARIA required owned elements (WCAG 1.3.1): tablist ""',
  ]);
});

test.each([
  '<div hidden role="tablist" aria-owns="test"></div>',
  '<div role="tablist" aria-owns="tests"></div>',
  '<div role="tablist" aria-owns="test"></div><div role="tablist" aria-owns="test"></div>',
  '<div role="menu" aria-owns="test"></div>',
])('an invalid owner cannot supply tab context: %s', (owner) => {
  const document = page(`${owner}<button role="tab" id="test">Tests</button>`);
  expect(failures(document)).toContain(
    'ff89c9 ARIA required context role (WCAG 1.3.1): tab "Tests"'
  );
});

test('a tablist cannot claim a missing or cyclic target', () => {
  for (const target of ['missing', 'tabs', 'outer']) {
    const document = page(
      `<div id="outer"><div id="tabs" role="tablist" aria-owns="${target}"></div></div>`
    );
    expect(failures(document)).toEqual([
      'bc4a75 ARIA required owned elements (WCAG 1.3.1): tablist ""',
    ]);
  }
});

test('ownership follows a remote wrapper without masking invalid local children', () => {
  const document = page(
    '<div role="menu" aria-owns="items"><p>Account</p></div>' +
      '<div id="items"><button role="menuitem">Sign out</button></div>'
  );
  expect(failures(document)).toEqual([
    'bc4a75 ARIA required owned elements (WCAG 1.3.1): menu ""',
  ]);
});
