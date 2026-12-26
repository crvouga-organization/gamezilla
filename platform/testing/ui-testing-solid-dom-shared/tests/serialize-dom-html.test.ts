import { describe, expect, test } from 'bun:test';
import { isBlankSnapshotHtml } from '@platform/ui-testing-solid-dom-shared/serialize-dom-html';

describe('isBlankSnapshotHtml', () => {
  test('treats undefined, empty, whitespace and non-breaking-space HTML as blank', () => {
    expect(isBlankSnapshotHtml(undefined)).toBe(true);
    expect(isBlankSnapshotHtml('')).toBe(true);
    expect(isBlankSnapshotHtml('   \n\t  ')).toBe(true);
    expect(
      isBlankSnapshotHtml('<body><div>&nbsp;&NBSP;\u00a0\u00a0</div></body>')
    ).toBe(true);
  });

  test('ignores head content and inspects body visibility thresholds', () => {
    const emptyShell =
      '<!DOCTYPE html><html><head><title>UI snapshot</title><style>body { display: block; }</style></head><body><div class="dom-root"></div></body></html>';
    expect(isBlankSnapshotHtml(emptyShell)).toBe(true);

    const shortShell = '<body><div class="dom-root">Loading</div></body>';
    expect(isBlankSnapshotHtml(shortShell)).toBe(true);

    const largeBodyWithShortText = `<body><div class="dom-root" data-pad="${'x'.repeat(4000)}">OK</div></body>`;
    expect(isBlankSnapshotHtml(largeBodyWithShortText)).toBe(false);

    const rendered =
      '<!DOCTYPE html><html><head><title>UI snapshot</title></head><body><div class="dom-root">Welcome ada@example.com</div></body></html>';
    expect(isBlankSnapshotHtml(rendered)).toBe(false);
  });

  test('strips script and style blocks even with spaced or attributed end tags', () => {
    expect(
      isBlankSnapshotHtml(
        '<body><script>const secretPayload = "not visible text";</script ></body>'
      )
    ).toBe(true);
    expect(
      isBlankSnapshotHtml(
        '<body><SCRIPT type="module">console.log("hidden content");</SCRIPT\t\n data-end="1"></body>'
      )
    ).toBe(true);
    expect(
      isBlankSnapshotHtml(
        '<body><style>.dom-root { display: flex; visibility: hidden; }</style ></body>'
      )
    ).toBe(true);
    expect(
      isBlankSnapshotHtml(
        '<body><script>const a = "</notscript>";</script ><p>Visible content</p></body>'
      )
    ).toBe(false);
  });

  test('handles unclosed tags, comments, nested markup patterns and quoted attributes', () => {
    expect(
      isBlankSnapshotHtml(
        '<body><script>const unclosedScript = "hidden text";</body>'
      )
    ).toBe(true);
    expect(
      isBlankSnapshotHtml(
        '<body><style>.unclosed { display: none; }</body>'
      )
    ).toBe(true);
    expect(isBlankSnapshotHtml('<body><script')).toBe(true);
    expect(
      isBlankSnapshotHtml('<body><scr<script></script>ipt></body>')
    ).toBe(true);
    expect(
      isBlankSnapshotHtml('<body><sty<style></style>le></body>')
    ).toBe(true);
    expect(isBlankSnapshotHtml('<body><scr<img>ipt></body>')).toBe(true);
    expect(
      isBlankSnapshotHtml(
        "<body><!-- don't count this comment as visible --></body>"
      )
    ).toBe(true);
    expect(
      isBlankSnapshotHtml(
        '<body><div title="a > b">Visible content</div></body>'
      )
    ).toBe(false);
    expect(
      isBlankSnapshotHtml(
        '<body><script>const s = "</body>";</script><!-- </body> --><p>Visible content</p></body >'
      )
    ).toBe(false);
    expect(
      isBlankSnapshotHtml('<div>1 < 2 and 3 > 1</div>')
    ).toBe(false);
  });
});
