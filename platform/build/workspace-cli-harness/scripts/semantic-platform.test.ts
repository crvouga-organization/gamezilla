import { expect, test } from 'bun:test';
import ts from 'typescript';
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
