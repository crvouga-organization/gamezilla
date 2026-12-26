import { describe, expect, test } from 'bun:test';
import { stripHtmlTags } from '@product/chess-puzzle-harness/puzzle-assistant-html';

describe('stripHtmlTags', () => {
  test('strips nested markup, comments, and quoted angle brackets from status text', () => {
    expect(
      stripHtmlTags(
        '<!--#--><span class="caption" data-label="a > b" data-speech-caption>Your knight on d2</span><!--/-->'
      )
    ).toBe('Your knight on d2');
  });

  test('preserves plain text after html comments containing apostrophes', () => {
    expect(
      stripHtmlTags("<!-- don't break --><span>Checkmate in one.</span>")
    ).toBe('Checkmate in one.');
  });

  test('leaves no html tag openers when stripping malformed or unclosed script payloads', () => {
    const payloads = [
      '<scr<script>ipt>alert(1)</script>',
      '<<script>alert(1)</script>',
      'Look at d2<script',
      'Look at d2<script src="evil.js"',
      'Look at d2<!-- <script>',
    ];

    for (const payload of payloads) {
      const stripped = stripHtmlTags(payload);
      expect(stripped).not.toContain('<');
      expect(stripped.toLowerCase()).not.toContain('<script');
    }

    expect(stripHtmlTags('Look at d2<script')).toBe('Look at d2');
    expect(stripHtmlTags('Look at d2<!-- <script>')).toBe('Look at d2');
  });
});
