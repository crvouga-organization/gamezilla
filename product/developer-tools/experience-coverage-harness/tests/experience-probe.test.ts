import { expect, spyOn, test } from 'bun:test';
import type { Page } from '@playwright/test';
import { launchPinnedBrowser } from '../src/browser-pool';
import { resolveChromeBinary } from '../src/chrome';
import { probeExperience } from '../src/experience-probe';

const viewport = { width: 390, height: 844 };

async function withStory(html: string, run: (page: Page) => Promise<void>) {
  const binary = resolveChromeBinary(process.env['BUN_CHROME_PATH']);
  if (!binary) throw new Error('Install the mise Chrome for Testing pin');
  const browser = await launchPinnedBrowser(binary);
  try {
    const page = await browser.newPage({ viewport });
    await page.setContent(
      '<!doctype html><div id="storybook-root">' + html + '</div>'
    );
    await run(page);
  } finally {
    await browser.close();
  }
}

test('trusted Tab and Shift+Tab cross both edges of an untrapped modal', async () => {
  await withStory(
    `
    <button id="before">Before</button>
    <div role="dialog" aria-modal="true">
      <button>One</button><button>Two</button>
    </div>
    <button id="after">After</button>`,
    async (page) => {
      const { findings, metrics } = await probeExperience(page);
      expect(findings.map((f) => [f.rule, f.target])).toEqual([
        ['dialog-focus-escape', 'button#after'],
        ['dialog-focus-escape', 'button#before'],
      ]);
      expect(metrics['dialogChecks']).toBe(2);
    }
  );
});

test('a dialog must retain focus in both directions even when just one boundary fails', async () => {
  await withStory(
    `
    <div role="dialog" aria-modal="true"><button>Only action</button></div>
    <script>
      document.addEventListener('keydown', event => {
        event.preventDefault();
        if (event.shiftKey) document.activeElement.blur();
      });
    </script>`,
    async (page) => {
      const { findings, metrics } = await probeExperience(page);
      expect(metrics['keyboardCandidates']).toBe(1);
      expect(metrics['focusedStops']).toBe(1);
      expect(findings.map((f) => f.rule)).toEqual(['keyboard-unreachable']);
    }
  );
});

test('trapped modal, essential activity and motion media query pass without activating or leaking state', async () => {
  await withStory(
    `
    <style>
      @keyframes spin { to { transform: rotate(1turn) } }
      .motion { width: 20px; height: 20px; animation: spin 2s infinite }
      @media (prefers-reduced-motion: reduce) { #optional { animation: none } }
    </style>
    <button>Outside</button>
    <div role="dialog" aria-modal="true">
      <button id="start">One</button><button id="end">Two</button>
      <div id="optional" class="motion"></div>
      <div class="motion" data-activity-motion></div>
    </div>
    <script>
      document.addEventListener('click', () => document.title = 'clicked');
      start.focus();
      document.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || !event.isTrusted) return;
        event.preventDefault();
        (event.shiftKey ? end : start).focus();
        document.title += event.shiftKey ? '-' : '+';
      });
    </script>`,
    async (page) => {
      const { findings } = await probeExperience(page);
      expect(findings).toEqual([]);
      expect(await page.title()).toBe('+-');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        'start'
      );
      expect(page.viewportSize()).toEqual(viewport);
      expect(
        await page.evaluate(
          () => matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      ).toBe(false);
    }
  );
});

test('reports running motion, new horizontal overflow, unreachable controls and an oversized story', async () => {
  await withStory(
    `
    <style>
      @keyframes move { from { transform: translateX(0) } to { transform: translateX(10px) } }
      #moving { height: 20px; width: 20px; animation: move 2s infinite }
    </style>
    <div id="moving"></div><button>Unreachable</button>
    <div style="width:355px;height:20px"></div>
    <script>document.addEventListener('keydown', event => event.preventDefault())</script>
    ${'<i></i>'.repeat(5000)}`,
    async (page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const { findings, metrics } = await probeExperience(page);
      expect(findings.map((f) => f.rule).sort()).toEqual([
        'dom-element-budget',
        'keyboard-unreachable',
        'reduced-motion',
        'resize-overflow',
      ]);
      expect(metrics['resizeOverflowPx']).toBeGreaterThan(0);
      expect(metrics['domElements']).toBeGreaterThan(5000);
      expect(page.viewportSize()).toEqual(viewport);
      expect(
        await page.evaluate(
          () => matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      ).toBe(true);
    }
  );
});

test('preexisting horizontal scroll cannot mask overflow after a resize or at 200% text', async () => {
  await withStory('<div style="width:520px">Content</div>', async (page) => {
    const { findings } = await probeExperience(page);
    expect(findings.map((f) => f.rule)).toEqual([
      'text-size-overflow',
      'resize-overflow',
      'restore-overflow',
    ]);
  });
});

test('reports hidden keyboard focus and a layout that fails to recover on restore', async () => {
  await withStory(
    `
    <button aria-hidden="true" id="hidden">Hidden</button>
    <button>Visible</button>
    <script>
      window.addEventListener('resize', () => {
        if (innerWidth === 390) document.body.style.width = '500px';
      });
    </script>`,
    async (page) => {
      const { findings } = await probeExperience(page);
      expect(findings).toContainEqual(
        expect.objectContaining({
          rule: 'hidden-focus',
          target: 'button#hidden',
        })
      );
      expect(findings).toContainEqual(
        expect.objectContaining({ rule: 'restore-overflow' })
      );
    }
  );
});

test('a failed resize propagates after returning viewport, motion, focus and scroll to their initial state', async () => {
  await withStory(
    `
    <button id="origin">First</button>
    <div style="height:2000px"></div><button>Last</button>
    <script>document.querySelector('#origin').focus(); window.scrollTo(0, 140)</script>`,
    async (page) => {
      const resize = page.setViewportSize.bind(page);
      const fail = spyOn(page, 'setViewportSize').mockImplementationOnce(
        async (size) => {
          await resize(size);
          throw new Error('resize failed');
        }
      );
      try {
        await expect(probeExperience(page)).rejects.toThrow('resize failed');
      } finally {
        fail.mockRestore();
      }
      expect(page.viewportSize()).toEqual(viewport);
      expect(
        await page.evaluate(() => ({
          focus: document.activeElement?.id,
          top: scrollY,
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        }))
      ).toEqual({ focus: 'origin', top: 140, reduced: false });
    }
  );
});

test('an informational story at the DOM budget with no interactive controls passes', async () => {
  await withStory('<i></i>'.repeat(5000), async (page) => {
    const { findings, metrics } = await probeExperience(page);
    expect(findings).toEqual([]);
    expect(metrics['domElements']).toBe(5000);
    expect(metrics['keyboardCandidates']).toBe(0);
    expect(metrics['focusedStops']).toBe(0);
  });
});

test('200% root text detects new overflow and restores the original size', async () => {
  await withStory(
    '<button style="width:18rem">Keep reading</button>',
    async (page) => {
      await page.addStyleTag({
        content: ':root { font-size: 15px !important; }',
      });
      const { findings, metrics } = await probeExperience(page);
      expect(metrics['textScale']).toBe(2);
      expect(findings.map((finding) => finding.rule)).toEqual([
        'text-size-overflow',
      ]);
      expect(
        await page.evaluate(
          () => getComputedStyle(document.documentElement).fontSize
        )
      ).toBe('15px');
    }
  );
});
