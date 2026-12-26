import { describe, expect, test } from 'bun:test';
import {
  hiddenProbeText,
  presencePeople,
} from '@product/spaces-harness/space-device-reads';
import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { fakeProductHarness } from './fake-product-harness';

function htmlHarness(html: string): ProductHarness {
  return fakeProductHarness({
    actors: new Map([
      [
        'alice',
        {
          ui: {
            activate: async () => {},
            snapshotHtml: async () => html,
          },
        },
      ],
    ]),
  });
}

describe('hiddenProbeText', () => {
  test('strips nested tags, comments, and quoted angle brackets from probe text', async () => {
    const s = htmlHarness(
      `<section hidden><span data-testid="${Handles.spacePresencePeople}"><!-- don't break --><b data-label="a > b">alice</b>\n<!---->bob<!----></span></section>`
    );

    expect(await hiddenProbeText(s, 'alice', Handles.spacePresencePeople)).toBe(
      'alice'
    );
  });

  test('reads multi-line presence probes without markup comments', async () => {
    const s = htmlHarness(
      `<section hidden><span data-testid="${Handles.spacePresencePeople}"><!---->alice\nbob<!----></span></section>`
    );

    expect(await presencePeople(s, 'alice')).toEqual(['alice', 'bob']);
  });

  test('leaves no html tag openers when probe content has malformed or unclosed script payloads', async () => {
    const payloads = [
      '<scr<script>ipt>alice',
      '<<script>alice',
      'alice<script',
      'alice<script src="evil.js"',
      'alice<!-- <script>',
      'alice<!-- <script',
      'alice<>bob',
    ];

    for (const payload of payloads) {
      const s = htmlHarness(
        `<section hidden><span data-testid="${Handles.spacePresencePeople}">${payload}</span></section>`
      );
      const text = await hiddenProbeText(
        s,
        'alice',
        Handles.spacePresencePeople
      );
      expect(text).not.toContain('<');
      expect(text.toLowerCase()).not.toContain('<script');
    }

    expect(
      await hiddenProbeText(
        htmlHarness(
          `<section hidden><span data-testid="${Handles.spacePresencePeople}">alice<script</span></section>`
        ),
        'alice',
        Handles.spacePresencePeople
      )
    ).toBe('alice');
    expect(
      await hiddenProbeText(
        htmlHarness(
          `<section hidden><span data-testid="${Handles.spacePresencePeople}">alice<!-- <script></span></section>`
        ),
        'alice',
        Handles.spacePresencePeople
      )
    ).toBe('alice');
  });
});
