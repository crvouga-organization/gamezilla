import { expect, test } from 'bun:test';
import { isBlankSnapshotHtml } from '@platform/ui-testing-solid-dom-shared/serialize-dom-html';

test('isBlankSnapshotHtml treats empty, whitespace, and non-breaking-space documents as blank', () => {
  const blankInputs = [
    undefined,
    '',
    '   \n\t  ',
    '<html><head><title>App Title Here</title></head><body></body></html>',
    '<body>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</body>',
    '<body>\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0</body>',
  ];
  for (const html of blankInputs) {
    expect(isBlankSnapshotHtml(html)).toBe(true);
  }
});

test('isBlankSnapshotHtml ignores script and style blocks including spaced or attributed closing tags', () => {
  const rawTextOnlyDocs = [
    '<body><script>window.__boot = "non-blank script payload";</script ></body>',
    '<body><script>window.__boot = "non-blank script payload";</SCRIPT\t\n ></body>',
    '<body><script>window.__boot = "non-blank script payload";</script data-end="1"></body>',
    '<body><style>body { display: grid; gap: 12px; }</style ></body>',
    '<body><script>const tag = "</scripture>"; const text = "non-blank";</script></body>',
    '<body><style>/* </stylesheet> */ .shell { display: block; }</style></body>',
  ];
  for (const html of rawTextOnlyDocs) {
    expect(isBlankSnapshotHtml(html)).toBe(true);
  }
});

test('isBlankSnapshotHtml ignores malformed, nested, or unclosed script, style, tag, and comment markup', () => {
  const malformedBlankDocs = [
    '<body><script>window.__boot = "unclosed script payload";',
    '<body><style>body { display: grid; gap: 12px; }',
    '<body><script src="evil.js" data-note="unclosed opening tag payload"',
    '<body><<script>window.__boot = "double-open script payload";</script></body>',
    '<body><<style>body { display: grid; gap: 12px; }</style></body>',
    '<body><div data-note="a > quoted angle bracket payload"></div></body>',
    '<body><!-- comment with > long enough text to look visible --></body>',
    '<body><!-- unclosed comment with <script>long enough text',
  ];
  for (const html of malformedBlankDocs) {
    expect(isBlankSnapshotHtml(html)).toBe(true);
  }
});

test('isBlankSnapshotHtml detects visible body text and shell-only threshold accurately', () => {
  expect(isBlankSnapshotHtml('<body>short</body>')).toBe(true);
  expect(isBlankSnapshotHtml('<body>12345678</body>')).toBe(false);
  expect(
    isBlankSnapshotHtml(`<body>${'<div></div>'.repeat(400)}a</body>`)
  ).toBe(false);
  expect(
    isBlankSnapshotHtml(
      '<html><head><style>/* <body>visible body text</body> */</style></head><body></body></html>'
    )
  ).toBe(true);
  expect(
    isBlankSnapshotHtml(
      '<html><head><title>App</title></head><body><script>boot()</script ><main>Welcome ada@example.com</main></body ></html>'
    )
  ).toBe(false);
  expect(
    isBlankSnapshotHtml(
      '<body><script>const close = "</body>";</script><main>Welcome ada@example.com</main></body>'
    )
  ).toBe(false);
  expect(isBlankSnapshotHtml('<div>Welcome ada@example.com</div>')).toBe(false);
});
