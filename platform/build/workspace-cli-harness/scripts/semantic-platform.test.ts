import { expect, test } from 'bun:test';
import ts from 'typescript';
import { contractViolations } from './semantic-boundary';
import { authoredMarkup } from './semantic-platform';
import { walkSyntaxTree } from './source-imports';

function firstStringLiteral(code: string): ts.Node {
  const file = ts.createSourceFile(
    'sample.ts',
    code,
    ts.ScriptTarget.Latest,
    true
  );
  let found: ts.Node | undefined;
  walkSyntaxTree(file, (node) => {
    if (
      found === undefined &&
      (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
    ) {
      found = node;
    }
  });
  if (found === undefined) {
    throw new Error('Expected a string or template literal in test input');
  }
  return found;
}

test('detects closed path and summary markup tags', () => {
  for (const literal of [
    `const s = '<path d="M0 0"/>';`,
    `const s = '<PATH\\td="M0 0">';`,
    `const s = '<summary class="a">Details</summary>';`,
    'const s = `<summary\n>`;',
  ]) {
    expect(authoredMarkup(firstStringLiteral(literal))).toBe(true);
  }
});

test('ignores unclosed path/summary fragments, bare tags, and RegExp inputs', () => {
  for (const literal of [
    `const s = '<path>';`,
    `const s = '<summary>';`,
    `const s = '><path d="M0 0"';`,
    `const s = '<summary\\tclass="a"';`,
    `const r = new RegExp('<path d="M0 0">');`,
  ]) {
    expect(authoredMarkup(firstStringLiteral(literal))).toBe(false);
  }
});

test('scans repeated <path and <summary prefixes in linear time', () => {
  const repeatedPath = '<path\t'.repeat(100_000);
  const repeatedSummary = '<summary\t'.repeat(100_000);

  expect(
    authoredMarkup(
      firstStringLiteral(`const s = ${JSON.stringify(repeatedPath)};`)
    )
  ).toBe(false);
  expect(
    authoredMarkup(
      firstStringLiteral(`const s = ${JSON.stringify(`${repeatedPath}>`)};`)
    )
  ).toBe(true);
  expect(
    authoredMarkup(
      firstStringLiteral(`const s = ${JSON.stringify(repeatedSummary)};`)
    )
  ).toBe(false);
  expect(
    authoredMarkup(
      firstStringLiteral(`const s = ${JSON.stringify(`${repeatedSummary}>`)};`)
    )
  ).toBe(true);
});

const WORKER = 'product/app-shell/app-shell-vite-server/src/offline-worker.js';
const ELSEWHERE = 'product/auth/auth-client/src/notices.ts';
const RAISE = 'await client.focus()';

test('the worker behind the app may bring an open window to the front', () => {
  expect(contractViolations('', [{ path: WORKER, text: RAISE }])).toEqual([]);
});

test.each([
  [WORKER, "document.createElement('button')"],
  [WORKER, 'client.blur()'],
  [ELSEWHERE, RAISE],
])('nothing else gives %s a hold on a page: %s', (path, text) => {
  expect(contractViolations('', [{ path, text }])).toHaveLength(1);
});
